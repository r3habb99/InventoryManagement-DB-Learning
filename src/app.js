const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const {
  sequelize,
  monitorConnection,
  closeConnection,
  logger,
} = require("./config/database");
const inventoryRoutes = require("./controllers/inventoryController");
const categoryRoutes = require("./controllers/categoryController");
const analyticsRoutes = require("./controllers/analyticsController");
const errorHandler = require("./middleware/errorHandler");
const requestLogger = require("./middleware/requestLogger");

class InventoryApp {
  constructor() {
    this.app = express();
    this.port = process.env.PORT || 3000;
    this.setupMiddleware();
    this.setupRoutes();
    this.setupErrorHandling();
  }

  setupMiddleware() {
    // Security middleware
    this.app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'"],
            imgSrc: ["'self'", "data:", "https:"],
          },
        },
      })
    );

    // CORS configuration
    this.app.use(
      cors({
        origin:
          process.env.NODE_ENV === "production"
            ? process.env.ALLOWED_ORIGINS?.split(",") || []
            : true,
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
        allowedHeaders: ["Content-Type", "Authorization"],
      })
    );

    // Rate limiting
    const limiter = rateLimit({
      windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
      max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 1000, // limit each IP to 100 requests per windowMs
      message: {
        error: "Too many requests from this IP, please try again later.",
        retryAfter: Math.ceil(
          (parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 900000) / 1000
        ),
      },
      standardHeaders: true,
      legacyHeaders: false,
    });
    this.app.use(limiter);

    // Body parsing middleware
    this.app.use(express.json({ limit: "10mb" }));
    this.app.use(express.urlencoded({ extended: true, limit: "10mb" }));

    // Request logging
    this.app.use(requestLogger);

    // Health check endpoint
    this.app.get("/health", async (req, res) => {
      try {
        await sequelize.authenticate();
        const pool = sequelize.connectionManager.pool;

        res.json({
          status: "healthy",
          timestamp: new Date().toISOString(),
          database: {
            connected: true,
            pool: {
              size: pool.size,
              available: pool.available,
              using: pool.using,
              waiting: pool.waiting,
            },
          },
          uptime: process.uptime(),
          memory: process.memoryUsage(),
          version: process.env.npm_package_version || "1.0.0",
        });
      } catch (error) {
        res.status(503).json({
          status: "unhealthy",
          timestamp: new Date().toISOString(),
          error: error.message,
        });
      }
    });

    // API documentation endpoint
    this.app.get("/", (req, res) => {
      res.json({
        name: "Inventory Management System API",
        version: "1.0.0",
        description:
          "Advanced inventory management with database optimization and race condition handling",
        endpoints: {
          health: "GET /health",
          categories: "GET|POST|PUT|DELETE /api/categories",
          products: "GET|POST|PUT|DELETE /api/products",
          inventory: "POST /api/inventory/update",
          reservations: "POST /api/inventory/reserve",
          analytics: "GET /api/analytics/*",
          documentation: "GET /api/docs",
        },
        features: [
          "Connection pooling with PostgreSQL",
          "Optimistic concurrency control",
          "Row-level locking for race condition prevention",
          "Transaction support with isolation levels",
          "Batch operations with deadlock prevention",
          "Inventory reservations and releases",
          "Query optimization and monitoring",
          "Comprehensive error handling and retry mechanisms",
        ],
      });
    });
  }

  setupRoutes() {
    // API routes
    this.app.use("/api/categories", categoryRoutes);
    this.app.use("/api/products", inventoryRoutes);
    this.app.use("/api/inventory", inventoryRoutes);
    this.app.use("/api/analytics", analyticsRoutes);

    // API documentation
    this.app.get("/api/docs", (req, res) => {
      res.json({
        openapi: "3.0.0",
        info: {
          title: "Inventory Management API",
          version: "1.0.0",
          description:
            "API for managing inventory with advanced database optimization",
        },
        paths: {
          "/api/products": {
            get: {
              summary: "Get products with filtering and pagination",
              parameters: [
                { name: "page", in: "query", schema: { type: "integer" } },
                { name: "limit", in: "query", schema: { type: "integer" } },
                { name: "category", in: "query", schema: { type: "string" } },
                { name: "lowStock", in: "query", schema: { type: "boolean" } },
              ],
            },
            post: {
              summary: "Create a new product",
              requestBody: {
                required: true,
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["sku", "name", "categoryId", "price", "cost"],
                      properties: {
                        sku: { type: "string" },
                        name: { type: "string" },
                        categoryId: { type: "string", format: "uuid" },
                        price: { type: "number" },
                        cost: { type: "number" },
                        quantity: { type: "integer" },
                        minStockLevel: { type: "integer" },
                      },
                    },
                  },
                },
              },
            },
          },
          "/api/inventory/update": {
            post: {
              summary: "Update product inventory",
              requestBody: {
                required: true,
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["productId", "quantity", "transactionType"],
                      properties: {
                        productId: { type: "string", format: "uuid" },
                        quantity: { type: "integer" },
                        transactionType: {
                          type: "string",
                          enum: ["IN", "OUT", "ADJUSTMENT"],
                        },
                        reference: { type: "string" },
                        notes: { type: "string" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });
    });

    // 404 handler for undefined routes
    this.app.use("*", (req, res) => {
      res.status(404).json({
        error: "Route not found",
        message: `The requested route ${req.method} ${req.originalUrl} does not exist`,
        availableEndpoints: [
          "GET /",
          "GET /health",
          "GET /api/docs",
          "GET /api/categories",
          "GET /api/products",
          "POST /api/inventory/update",
        ],
      });
    });
  }

  setupErrorHandling() {
    this.app.use(errorHandler);
  }

  async start() {
    try {
      // Initialize database connection
      await monitorConnection();

      // Sync database (in production, use migrations instead)
      if (process.env.NODE_ENV !== "production") {
        await sequelize.sync({ alter: false });
        logger.info("Database synchronized");
      }

      // Start server
      this.server = this.app.listen(this.port, () => {
        logger.info(`Inventory Management API server started`, {
          port: this.port,
          environment: process.env.NODE_ENV || "development",
          pid: process.pid,
        });
      });

      // Graceful shutdown handling
      this.setupGracefulShutdown();
    } catch (error) {
      logger.error("Failed to start server", { error: error.message });
      process.exit(1);
    }
  }

  setupGracefulShutdown() {
    const gracefulShutdown = async (signal) => {
      logger.info(`Received ${signal}, starting graceful shutdown...`);

      if (this.server) {
        this.server.close(async () => {
          logger.info("HTTP server closed");

          try {
            await closeConnection();
            logger.info("Database connection closed");
            process.exit(0);
          } catch (error) {
            logger.error("Error during shutdown", { error: error.message });
            process.exit(1);
          }
        });
      }
    };

    process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => gracefulShutdown("SIGINT"));

    process.on("uncaughtException", (error) => {
      logger.error("Uncaught Exception", {
        error: error.message,
        stack: error.stack,
      });
      process.exit(1);
    });

    process.on("unhandledRejection", (reason, promise) => {
      logger.error("Unhandled Rejection", { reason, promise });
      process.exit(1);
    });
  }
}

// Start the application if this file is run directly
if (require.main === module) {
  const app = new InventoryApp();
  app.start();
}

module.exports = InventoryApp;
