const { sequelize } = require("../config/database");
const { Product, InventoryTransaction, Category } = require("../models");
const { v4: uuidv4 } = require("uuid");
const { logger } = require("../config/database");
const { Sequelize } = require("sequelize");

class InventoryService {
  /**
   * Update product inventory with transaction support and optimistic locking
   */
  static async updateInventory(
    productId,
    quantity,
    transactionType,
    options = {}
  ) {
    const transaction = await sequelize.transaction({
      isolationLevel: Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED,
    });

    try {
      // Lock the product row for update to prevent race conditions
      const product = await Product.findByPk(productId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!product) {
        throw new Error("Product not found");
      }

      // Create inventory transaction with automatic quantity calculations
      const inventoryTransaction = await InventoryTransaction.createTransaction(
        {
          productId,
          transactionType,
          quantity,
          unitCost: options.unitCost,
          reference: options.reference,
          notes: options.notes,
          userId: options.userId,
          batchId: options.batchId,
        },
        transaction
      );

      await transaction.commit();

      logger.info("Inventory updated successfully", {
        productId,
        transactionType,
        quantity,
        transactionId: inventoryTransaction.id,
      });

      return {
        success: true,
        transaction: inventoryTransaction,
        product: await Product.findByPk(productId, {
          include: [{ model: Category, as: "category" }],
        }),
      };
    } catch (error) {
      await transaction.rollback();
      logger.error("Inventory update failed", {
        productId,
        transactionType,
        quantity,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Batch update multiple products with atomic transaction
   */
  static async batchUpdateInventory(updates, options = {}) {
    const batchId = options.batchId || uuidv4();
    const transaction = await sequelize.transaction({
      isolationLevel: Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    });

    const results = [];
    const errors = [];

    try {
      // Sort updates by productId to prevent deadlocks
      const sortedUpdates = updates.sort((a, b) =>
        a.productId.localeCompare(b.productId)
      );

      for (const update of sortedUpdates) {
        try {
          const inventoryTransaction =
            await InventoryTransaction.createTransaction(
              {
                ...update,
                batchId,
                userId: options.userId,
              },
              transaction
            );

          results.push({
            productId: update.productId,
            success: true,
            transactionId: inventoryTransaction.id,
          });
        } catch (error) {
          errors.push({
            productId: update.productId,
            error: error.message,
          });
        }
      }

      if (errors.length > 0 && options.failOnAnyError !== false) {
        throw new Error(
          `Batch update failed for ${errors.length} products: ${errors.map((e) => e.error).join(", ")}`
        );
      }

      await transaction.commit();

      logger.info("Batch inventory update completed", {
        batchId,
        successCount: results.length,
        errorCount: errors.length,
      });

      return {
        success: true,
        batchId,
        results,
        errors,
      };
    } catch (error) {
      await transaction.rollback();
      logger.error("Batch inventory update failed", {
        batchId,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Reserve inventory for orders with deadlock prevention
   */
  static async reserveInventory(reservations, options = {}) {
    const batchId = options.batchId || uuidv4();
    const transaction = await sequelize.transaction({
      isolationLevel: Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED,
    });

    try {
      // Sort by productId to prevent deadlocks
      const sortedReservations = reservations.sort((a, b) =>
        a.productId.localeCompare(b.productId)
      );
      const results = [];

      for (const reservation of sortedReservations) {
        const product = await Product.findByPk(reservation.productId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (!product) {
          throw new Error(`Product ${reservation.productId} not found`);
        }

        const availableQuantity = product.quantity - product.reservedQuantity;
        if (availableQuantity < reservation.quantity) {
          throw new Error(
            `Insufficient inventory for product ${product.sku}. Available: ${availableQuantity}, Requested: ${reservation.quantity}`
          );
        }

        const inventoryTransaction =
          await InventoryTransaction.createTransaction(
            {
              productId: reservation.productId,
              transactionType: "RESERVED",
              quantity: reservation.quantity,
              reference: reservation.reference,
              notes: reservation.notes,
              userId: options.userId,
              batchId,
            },
            transaction
          );

        results.push({
          productId: reservation.productId,
          quantity: reservation.quantity,
          transactionId: inventoryTransaction.id,
        });
      }

      await transaction.commit();

      logger.info("Inventory reserved successfully", {
        batchId,
        reservationCount: results.length,
      });

      return {
        success: true,
        batchId,
        reservations: results,
      };
    } catch (error) {
      await transaction.rollback();
      logger.error("Inventory reservation failed", {
        batchId,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Release reserved inventory
   */
  static async releaseReservation(batchId, options = {}) {
    const transaction = await sequelize.transaction({
      isolationLevel: Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED,
    });

    try {
      // Get all reserved transactions for this batch
      const reservedTransactions = await InventoryTransaction.findAll({
        where: {
          batchId,
          transactionType: "RESERVED",
        },
        transaction,
      });

      if (reservedTransactions.length === 0) {
        throw new Error("No reserved inventory found for this batch");
      }

      const results = [];

      for (const reservedTransaction of reservedTransactions) {
        const releaseTransaction = await InventoryTransaction.createTransaction(
          {
            productId: reservedTransaction.productId,
            transactionType: "RELEASED",
            quantity: Math.abs(reservedTransaction.quantity),
            reference: options.reference || `Release for batch ${batchId}`,
            notes: options.notes,
            userId: options.userId,
            batchId: uuidv4(), // New batch for releases
          },
          transaction
        );

        results.push({
          productId: reservedTransaction.productId,
          quantity: Math.abs(reservedTransaction.quantity),
          transactionId: releaseTransaction.id,
        });
      }

      await transaction.commit();

      logger.info("Inventory reservation released", {
        originalBatchId: batchId,
        releaseCount: results.length,
      });

      return {
        success: true,
        releases: results,
      };
    } catch (error) {
      await transaction.rollback();
      logger.error("Inventory release failed", {
        batchId,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Get inventory status with low stock alerts
   */
  static async getInventoryStatus(options = {}) {
    try {
      const whereClause = {};
      if (options.categoryId) {
        whereClause.categoryId = options.categoryId;
      }
      if (options.activeOnly !== false) {
        whereClause.isActive = true;
      }

      const products = await Product.findAll({
        where: whereClause,
        include: [
          {
            model: Category,
            as: "category",
            attributes: ["id", "name"],
          },
        ],
        order: [["name", "ASC"]],
        limit: options.limit,
        offset: options.offset,
      });

      const inventory = products.map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        category: product.category.name,
        quantity: product.quantity,
        reservedQuantity: product.reservedQuantity,
        availableQuantity: product.getAvailableQuantity(),
        minStockLevel: product.minStockLevel,
        maxStockLevel: product.maxStockLevel,
        isLowStock: product.isLowStock(),
        isOutOfStock: product.isOutOfStock(),
        inventoryValue: product.getInventoryValue(),
        status: product.isOutOfStock()
          ? "OUT_OF_STOCK"
          : product.isLowStock()
            ? "LOW_STOCK"
            : "IN_STOCK",
      }));

      const summary = {
        totalProducts: inventory.length,
        lowStockCount: inventory.filter((p) => p.isLowStock).length,
        outOfStockCount: inventory.filter((p) => p.isOutOfStock).length,
        totalValue: inventory.reduce((sum, p) => sum + p.inventoryValue, 0),
      };

      return {
        inventory,
        summary,
      };
    } catch (error) {
      logger.error("Failed to get inventory status", { error: error.message });
      throw error;
    }
  }

  /**
   * Simulate concurrent updates for testing race conditions
   */
  static async simulateConcurrentUpdates(
    productId,
    updateCount = 1000,
    options = {}
  ) {
    const startTime = Date.now();
    const promises = [];
    const results = {
      successful: 0,
      failed: 0,
      errors: [],
    };

    logger.info("Starting concurrent update simulation", {
      productId,
      updateCount,
      concurrency: options.concurrency || 10,
    });

    // Create batches to control concurrency
    const batchSize = options.concurrency || 10;
    const batches = [];

    for (let i = 0; i < updateCount; i += batchSize) {
      const batch = [];
      for (let j = i; j < Math.min(i + batchSize, updateCount); j++) {
        batch.push(j);
      }
      batches.push(batch);
    }

    // Process batches sequentially, but items within batch concurrently
    for (const batch of batches) {
      const batchPromises = batch.map(async (index) => {
        try {
          const quantity = Math.floor(Math.random() * 10) + 1;
          const transactionType = Math.random() > 0.5 ? "IN" : "OUT";

          await this.updateInventory(productId, quantity, transactionType, {
            reference: `Concurrent-Test-${index}`,
            notes: `Concurrent update test #${index}`,
            userId: `test-user-${index % 10}`,
          });

          results.successful++;
        } catch (error) {
          results.failed++;
          results.errors.push({
            index,
            error: error.message,
          });
        }
      });

      await Promise.all(batchPromises);
    }

    const endTime = Date.now();
    const duration = endTime - startTime;

    logger.info("Concurrent update simulation completed", {
      productId,
      duration: `${duration}ms`,
      successful: results.successful,
      failed: results.failed,
      throughput: `${(results.successful / (duration / 1000)).toFixed(2)} updates/sec`,
    });

    return {
      ...results,
      duration,
      throughput: results.successful / (duration / 1000),
    };
  }
}

module.exports = InventoryService;
