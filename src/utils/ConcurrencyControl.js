const { sequelize } = require("../config/database");
const { logger } = require("../config/database");
const { Sequelize } = require("sequelize");

class ConcurrencyControl {
  /**
   * Retry mechanism for handling deadlocks and optimistic lock failures
   */
  static async withRetry(operation, options = {}) {
    const maxRetries = options.maxRetries || 3;
    const baseDelay = options.baseDelay || 100;
    const maxDelay = options.maxDelay || 1000;

    let lastError;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;

        // Check if error is retryable
        if (!this.isRetryableError(error) || attempt === maxRetries) {
          throw error;
        }

        // Calculate delay with exponential backoff and jitter
        const delay = Math.min(
          baseDelay * Math.pow(2, attempt - 1) + Math.random() * 100,
          maxDelay
        );

        logger.warn("Retrying operation due to concurrency error", {
          attempt,
          maxRetries,
          delay,
          error: error.message,
        });

        await this.sleep(delay);
      }
    }

    throw lastError;
  }

  /**
   * Check if an error is retryable (deadlock, optimistic lock failure, etc.)
   */
  static isRetryableError(error) {
    const retryablePatterns = [
      /deadlock detected/i,
      /optimistic lock/i,
      /could not serialize access/i,
      /lock wait timeout/i,
      /connection was killed/i,
      /connection lost/i,
      /ECONNRESET/i,
      /SequelizeOptimisticLockError/i,
      /SequelizeTimeoutError/i,
    ];

    return retryablePatterns.some((pattern) => pattern.test(error.message));
  }

  /**
   * Distributed lock implementation using database
   */
  static async acquireLock(lockName, timeout = 30000) {
    const lockId = `lock_${lockName}_${Date.now()}_${Math.random()}`;
    const expiresAt = new Date(Date.now() + timeout);

    try {
      // Try to acquire lock
      const [result] = await sequelize.query(
        `
        INSERT INTO distributed_locks (lock_name, lock_id, expires_at, created_at)
        VALUES (:lockName, :lockId, :expiresAt, NOW())
        ON CONFLICT (lock_name) DO NOTHING
        RETURNING lock_id
      `,
        {
          replacements: { lockName, lockId, expiresAt },
          type: sequelize.QueryTypes.SELECT,
        }
      );

      if (result && result.lock_id === lockId) {
        logger.debug("Lock acquired", { lockName, lockId });
        return lockId;
      }

      // Lock already exists, check if expired
      await this.cleanupExpiredLocks();

      // Try again after cleanup
      const [retryResult] = await sequelize.query(
        `
        INSERT INTO distributed_locks (lock_name, lock_id, expires_at, created_at)
        VALUES (:lockName, :lockId, :expiresAt, NOW())
        ON CONFLICT (lock_name) DO NOTHING
        RETURNING lock_id
      `,
        {
          replacements: { lockName, lockId, expiresAt },
          type: sequelize.QueryTypes.SELECT,
        }
      );

      if (retryResult && retryResult.lock_id === lockId) {
        logger.debug("Lock acquired after cleanup", { lockName, lockId });
        return lockId;
      }

      throw new Error(`Failed to acquire lock: ${lockName}`);
    } catch (error) {
      logger.error("Lock acquisition failed", {
        lockName,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Release distributed lock
   */
  static async releaseLock(lockName, lockId) {
    try {
      const [result] = await sequelize.query(
        `
        DELETE FROM distributed_locks 
        WHERE lock_name = :lockName AND lock_id = :lockId
        RETURNING lock_id
      `,
        {
          replacements: { lockName, lockId },
          type: sequelize.QueryTypes.SELECT,
        }
      );

      if (result && result.lock_id === lockId) {
        logger.debug("Lock released", { lockName, lockId });
        return true;
      }

      logger.warn("Lock not found or already released", { lockName, lockId });
      return false;
    } catch (error) {
      logger.error("Lock release failed", {
        lockName,
        lockId,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Execute operation with distributed lock
   */
  static async withLock(lockName, operation, timeout = 30000) {
    let lockId = null;

    try {
      lockId = await this.acquireLock(lockName, timeout);
      return await operation();
    } finally {
      if (lockId) {
        await this.releaseLock(lockName, lockId);
      }
    }
  }

  /**
   * Clean up expired locks
   */
  static async cleanupExpiredLocks() {
    try {
      const [results] = await sequelize.query(
        `
        DELETE FROM distributed_locks 
        WHERE expires_at < NOW()
        RETURNING lock_name
      `,
        {
          type: sequelize.QueryTypes.SELECT,
        }
      );

      if (results.length > 0) {
        logger.info("Cleaned up expired locks", { count: results.length });
      }

      return results.length;
    } catch (error) {
      logger.error("Lock cleanup failed", { error: error.message });
      return 0;
    }
  }

  /**
   * Optimistic locking helper
   */
  static async updateWithOptimisticLock(model, id, updates, maxRetries = 3) {
    return await this.withRetry(
      async () => {
        const transaction = await sequelize.transaction({
          isolationLevel: Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED,
        });

        try {
          const instance = await model.findByPk(id, {
            transaction,
            lock: transaction.LOCK.UPDATE,
          });

          if (!instance) {
            throw new Error("Record not found");
          }

          const currentVersion = instance.version || 0;
          const updateData = {
            ...updates,
            version: currentVersion + 1,
          };

          const [affectedRows] = await model.update(updateData, {
            where: {
              id: id,
              version: currentVersion,
            },
            transaction,
          });

          if (affectedRows === 0) {
            throw new Error(
              "Optimistic lock failed: Record was modified by another process"
            );
          }

          await transaction.commit();

          // Return updated instance
          return await model.findByPk(id);
        } catch (error) {
          await transaction.rollback();
          throw error;
        }
      },
      { maxRetries }
    );
  }

  /**
   * Batch processing with concurrency control
   */
  static async processBatch(items, processor, options = {}) {
    const batchSize = options.batchSize || 10;
    const maxConcurrency = options.maxConcurrency || 5;
    const results = [];
    const errors = [];

    // Process items in batches
    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);

      // Limit concurrency within batch
      const semaphore = new Semaphore(maxConcurrency);

      const batchPromises = batch.map(async (item, index) => {
        await semaphore.acquire();

        try {
          const result = await this.withRetry(() => processor(item, i + index));
          results.push({ index: i + index, result });
        } catch (error) {
          errors.push({ index: i + index, item, error: error.message });
        } finally {
          semaphore.release();
        }
      });

      await Promise.all(batchPromises);
    }

    return { results, errors };
  }

  /**
   * Sleep utility
   */
  static sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * Simple semaphore implementation for concurrency control
 */
class Semaphore {
  constructor(maxConcurrency) {
    this.maxConcurrency = maxConcurrency;
    this.currentConcurrency = 0;
    this.queue = [];
  }

  async acquire() {
    return new Promise((resolve) => {
      if (this.currentConcurrency < this.maxConcurrency) {
        this.currentConcurrency++;
        resolve();
      } else {
        this.queue.push(resolve);
      }
    });
  }

  release() {
    this.currentConcurrency--;
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      this.currentConcurrency++;
      next();
    }
  }
}

module.exports = { ConcurrencyControl, Semaphore };
