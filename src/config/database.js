const { Sequelize } = require("sequelize");
const winston = require("winston");
require("dotenv").config();

// Configure logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      ),
    }),
  ],
});

// Database configuration with optimized connection pooling
const dbConfig = {
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT || 5432,
  database:
    process.env.NODE_ENV === "test"
      ? process.env.TEST_DB_NAME || "inventory_management_test"
      : process.env.DB_NAME || "inventory_management",
  username: process.env.DB_USER || "admin",
  password: process.env.DB_PASSWORD || "admin",
  dialect: process.env.DB_DIALECT || "postgres",

  // Optimized connection pool configuration
  pool: {
    max: parseInt(process.env.DB_POOL_MAX) || 20, // Maximum connections
    min: parseInt(process.env.DB_POOL_MIN) || 5, // Minimum connections
    acquire: parseInt(process.env.DB_POOL_ACQUIRE) || 30000, // Max time to get connection (ms)
    idle: parseInt(process.env.DB_POOL_IDLE) || 10000, // Max idle time before releasing (ms)
    evict: 1000, // Check for idle connections every 1s
    handleDisconnects: true, // Automatically handle disconnects
  },

  // Query optimization settings
  dialectOptions: {
    ssl:
      process.env.NODE_ENV === "production"
        ? {
            require: true,
            rejectUnauthorized: false,
          }
        : false,
    // Enable prepared statements for better performance
    prependSearchPath: true,
    // Connection timeout
    connectTimeout: 60000,
    // Statement timeout
    statement_timeout: 30000,
    // Idle in transaction timeout
    idle_in_transaction_session_timeout: 30000,
  },

  // Logging configuration
  logging: (sql, timing) => {
    if (process.env.NODE_ENV !== "test") {
      logger.info("Database Query", {
        sql: sql.substring(0, 200) + (sql.length > 200 ? "..." : ""),
        timing: timing ? `${timing}ms` : "N/A",
      });
    }
  },

  // Performance optimizations
  benchmark: true, // Enable query timing
  logQueryParameters: process.env.NODE_ENV === "development",

  // Transaction settings
  transactionType: "IMMEDIATE", // Start transactions immediately
  isolationLevel: Sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED,

  // Retry configuration for connection issues
  retry: {
    max: 3,
    match: [
      /ETIMEDOUT/,
      /EHOSTUNREACH/,
      /ECONNRESET/,
      /ECONNREFUSED/,
      /ETIMEDOUT/,
      /ESOCKETTIMEDOUT/,
      /EHOSTUNREACH/,
      /EPIPE/,
      /EAI_AGAIN/,
      /SequelizeConnectionError/,
      /SequelizeConnectionRefusedError/,
      /SequelizeHostNotFoundError/,
      /SequelizeHostNotReachableError/,
      /SequelizeInvalidConnectionError/,
      /SequelizeConnectionTimedOutError/,
    ],
  },
};

// Create Sequelize instance with optimized configuration
const sequelize = new Sequelize(dbConfig);

// Connection health monitoring
const monitorConnection = async () => {
  try {
    await sequelize.authenticate();
    logger.info("Database connection established successfully", {
      host: dbConfig.host,
      database: dbConfig.database,
      poolMax: dbConfig.pool.max,
      poolMin: dbConfig.pool.min,
    });

    // Log pool statistics
    const pool = sequelize.connectionManager.pool;
    logger.info("Connection Pool Status", {
      size: pool.size,
      available: pool.available,
      using: pool.using,
      waiting: pool.waiting,
    });
  } catch (error) {
    logger.error("Unable to connect to database:", error);
    throw error;
  }
};

// Graceful shutdown handler
const closeConnection = async () => {
  try {
    await sequelize.close();
    logger.info("Database connection closed successfully");
  } catch (error) {
    logger.error("Error closing database connection:", error);
    throw error;
  }
};

// Export configuration and utilities
module.exports = {
  sequelize,
  dbConfig,
  monitorConnection,
  closeConnection,
  logger,
};
