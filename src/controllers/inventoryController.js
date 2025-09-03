const express = require("express");
const { Product, Category, InventoryTransaction } = require("../models");
const InventoryService = require("../services/InventoryService");
const { ConcurrencyControl } = require("../utils/ConcurrencyControl");
const Joi = require("joi");
const { logger } = require("../config/database");

const router = express.Router();

// Validation schemas
const productSchema = Joi.object({
  sku: Joi.string().min(3).max(50).required(),
  name: Joi.string().min(2).max(200).required(),
  description: Joi.string().max(1000).optional(),
  categoryId: Joi.string().uuid().required(),
  price: Joi.number().min(0).precision(2).required(),
  cost: Joi.number().min(0).precision(2).required(),
  quantity: Joi.number().integer().min(0).default(0),
  minStockLevel: Joi.number().integer().min(0).default(0),
  maxStockLevel: Joi.number().integer().min(0).optional(),
  isActive: Joi.boolean().default(true),
});

const inventoryUpdateSchema = Joi.object({
  productId: Joi.string().uuid().required(),
  quantity: Joi.number().integer().not(0).required(),
  transactionType: Joi.string().valid("IN", "OUT", "ADJUSTMENT").required(),
  unitCost: Joi.number().min(0).precision(2).optional(),
  reference: Joi.string().max(100).optional(),
  notes: Joi.string().max(1000).optional(),
  userId: Joi.string().max(50).optional(),
});

const batchUpdateSchema = Joi.object({
  updates: Joi.array().items(inventoryUpdateSchema).min(1).max(100).required(),
  failOnAnyError: Joi.boolean().default(true),
  userId: Joi.string().max(50).optional(),
});

const reservationSchema = Joi.object({
  reservations: Joi.array()
    .items(
      Joi.object({
        productId: Joi.string().uuid().required(),
        quantity: Joi.number().integer().min(1).required(),
        reference: Joi.string().max(100).optional(),
        notes: Joi.string().max(1000).optional(),
      })
    )
    .min(1)
    .max(50)
    .required(),
  userId: Joi.string().max(50).optional(),
});

// GET /api/products - Get products with filtering and pagination
router.get("/", async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = (page - 1) * limit;

    const whereClause = {};
    const includeClause = [
      {
        model: Category,
        as: "category",
        attributes: ["id", "name"],
      },
    ];

    // Apply filters
    if (req.query.category) {
      whereClause.categoryId = req.query.category;
    }

    if (req.query.active !== undefined) {
      whereClause.isActive = req.query.active === "true";
    }

    if (req.query.sku) {
      whereClause.sku = {
        [require("sequelize").Op.iLike]: `%${req.query.sku}%`,
      };
    }

    if (req.query.name) {
      whereClause.name = {
        [require("sequelize").Op.iLike]: `%${req.query.name}%`,
      };
    }

    let products;
    let total;

    if (req.query.lowStock === "true") {
      // Special handling for low stock products
      products = await Product.findLowStockProducts(limit);
      total = products.length;
    } else {
      const result = await Product.findAndCountAll({
        where: whereClause,
        include: includeClause,
        limit,
        offset,
        order: [["name", "ASC"]],
        distinct: true,
      });

      products = result.rows;
      total = result.count;
    }

    // Add computed fields
    const enrichedProducts = products.map((product) => ({
      ...product.toJSON(),
      availableQuantity: product.getAvailableQuantity(),
      isLowStock: product.isLowStock(),
      isOutOfStock: product.isOutOfStock(),
      inventoryValue: product.getInventoryValue(),
    }));

    res.json({
      products: enrichedProducts,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/inventory/status - Get inventory status
router.get("/status", async (req, res, next) => {
  try {
    const options = {
      categoryId: req.query.categoryId,
      activeOnly: req.query.activeOnly !== "false",
      limit: Math.min(parseInt(req.query.limit) || 100, 1000),
      offset: parseInt(req.query.offset) || 0,
    };

    const result = await InventoryService.getInventoryStatus(options);

    res.json({
      message: "Inventory status retrieved successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/products/:id - Get single product
router.get("/:id", async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id, {
      include: [
        {
          model: Category,
          as: "category",
        },
      ],
    });

    if (!product) {
      return res.status(404).json({
        error: "Product not found",
        message: `Product with ID ${req.params.id} does not exist`,
      });
    }

    // Get recent transactions
    const recentTransactions = await InventoryTransaction.getProductHistory(
      product.id,
      { limit: 10, includeProduct: false }
    );

    res.json({
      product: {
        ...product.toJSON(),
        availableQuantity: product.getAvailableQuantity(),
        isLowStock: product.isLowStock(),
        isOutOfStock: product.isOutOfStock(),
        inventoryValue: product.getInventoryValue(),
        potentialProfit: product.getPotentialProfit(),
      },
      recentTransactions,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/products - Create new product
router.post("/", async (req, res, next) => {
  try {
    const { error, value } = productSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: "Validation Error",
        message: error.details[0].message,
        details: error.details,
      });
    }

    const product = await Product.create(value);

    // Load with category for response
    const productWithCategory = await Product.findByPk(product.id, {
      include: [{ model: Category, as: "category" }],
    });

    logger.info("Product created", {
      productId: product.id,
      sku: product.sku,
      userId: req.body.userId,
    });

    res.status(201).json({
      message: "Product created successfully",
      product: productWithCategory,
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/products/:id - Update product
router.put("/:id", async (req, res, next) => {
  try {
    const { error, value } = productSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: "Validation Error",
        message: error.details[0].message,
        details: error.details,
      });
    }

    const product = await Product.findByPk(req.params.id);
    if (!product) {
      return res.status(404).json({
        error: "Product not found",
        message: `Product with ID ${req.params.id} does not exist`,
      });
    }

    // Use optimistic locking for updates
    const updatedProduct = await product.updateWithOptimisticLock(value);

    // Load with category for response
    const productWithCategory = await Product.findByPk(updatedProduct.id, {
      include: [{ model: Category, as: "category" }],
    });

    logger.info("Product updated", {
      productId: product.id,
      sku: product.sku,
      userId: req.body.userId,
    });

    res.json({
      message: "Product updated successfully",
      product: productWithCategory,
    });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/products/:id - Delete product
router.delete("/:id", async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id);
    if (!product) {
      return res.status(404).json({
        error: "Product not found",
        message: `Product with ID ${req.params.id} does not exist`,
      });
    }

    // Check if product has transactions
    const transactionCount = await InventoryTransaction.count({
      where: { productId: product.id },
    });

    if (transactionCount > 0) {
      return res.status(400).json({
        error: "Cannot Delete Product",
        message:
          "Product has transaction history and cannot be deleted. Consider deactivating instead.",
        suggestion: "Use PUT /api/products/:id with isActive: false",
      });
    }

    await product.destroy();

    logger.info("Product deleted", {
      productId: product.id,
      sku: product.sku,
      userId: req.body.userId,
    });

    res.json({
      message: "Product deleted successfully",
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/inventory/update - Update inventory
router.post("/update", async (req, res, next) => {
  try {
    const { error, value } = inventoryUpdateSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: "Validation Error",
        message: error.details[0].message,
        details: error.details,
      });
    }

    const result = await InventoryService.updateInventory(
      value.productId,
      value.quantity,
      value.transactionType,
      {
        unitCost: value.unitCost,
        reference: value.reference,
        notes: value.notes,
        userId: value.userId || req.ip,
      }
    );

    res.json({
      message: "Inventory updated successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/inventory/batch-update - Batch update inventory
router.post("/batch-update", async (req, res, next) => {
  try {
    const { error, value } = batchUpdateSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: "Validation Error",
        message: error.details[0].message,
        details: error.details,
      });
    }

    const result = await InventoryService.batchUpdateInventory(value.updates, {
      failOnAnyError: value.failOnAnyError,
      userId: value.userId || req.ip,
    });

    res.json({
      message: "Batch inventory update completed",
      ...result,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/inventory/reserve - Reserve inventory
router.post("/reserve", async (req, res, next) => {
  try {
    const { error, value } = reservationSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: "Validation Error",
        message: error.details[0].message,
        details: error.details,
      });
    }

    const result = await InventoryService.reserveInventory(value.reservations, {
      userId: value.userId || req.ip,
    });

    res.json({
      message: "Inventory reserved successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/inventory/release/:batchId - Release reservation
router.post("/release/:batchId", async (req, res, next) => {
  try {
    const result = await InventoryService.releaseReservation(
      req.params.batchId,
      {
        reference: req.body.reference,
        notes: req.body.notes,
        userId: req.body.userId || req.ip,
      }
    );

    res.json({
      message: "Reservation released successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
