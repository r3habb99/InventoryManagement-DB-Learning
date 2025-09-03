const express = require('express');
const { Category, Product } = require('../models');
const Joi = require('joi');
const { logger } = require('../config/database');

const router = express.Router();

// Validation schema
const categorySchema = Joi.object({
  name: Joi.string().min(2).max(100).required(),
  description: Joi.string().max(1000).optional(),
  isActive: Joi.boolean().default(true)
});

// GET /api/categories - Get all categories
router.get('/', async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = (page - 1) * limit;

    const whereClause = {};
    
    if (req.query.active !== undefined) {
      whereClause.isActive = req.query.active === 'true';
    }

    if (req.query.name) {
      whereClause.name = { [require('sequelize').Op.iLike]: `%${req.query.name}%` };
    }

    const { rows: categories, count: total } = await Category.findAndCountAll({
      where: whereClause,
      limit,
      offset,
      order: [['name', 'ASC']],
      include: req.query.includeProducts === 'true' ? [{
        model: Product,
        as: 'products',
        attributes: ['id', 'sku', 'name', 'quantity', 'isActive'],
        where: { isActive: true },
        required: false
      }] : []
    });

    // Add computed fields
    const enrichedCategories = await Promise.all(
      categories.map(async (category) => {
        const productCount = await category.getActiveProductsCount();
        const inventoryValue = await category.getTotalInventoryValue();
        
        return {
          ...category.toJSON(),
          productCount,
          inventoryValue
        };
      })
    );

    res.json({
      categories: enrichedCategories,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1
      }
    });

  } catch (error) {
    next(error);
  }
});

// GET /api/categories/:id - Get single category
router.get('/:id', async (req, res, next) => {
  try {
    const category = await Category.findByPk(req.params.id, {
      include: [{
        model: Product,
        as: 'products',
        where: { isActive: true },
        required: false,
        order: [['name', 'ASC']]
      }]
    });

    if (!category) {
      return res.status(404).json({
        error: 'Category not found',
        message: `Category with ID ${req.params.id} does not exist`
      });
    }

    const productCount = await category.getActiveProductsCount();
    const inventoryValue = await category.getTotalInventoryValue();

    res.json({
      category: {
        ...category.toJSON(),
        productCount,
        inventoryValue
      }
    });

  } catch (error) {
    next(error);
  }
});

// POST /api/categories - Create new category
router.post('/', async (req, res, next) => {
  try {
    const { error, value } = categorySchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: 'Validation Error',
        message: error.details[0].message,
        details: error.details
      });
    }

    const category = await Category.create(value);

    logger.info('Category created', {
      categoryId: category.id,
      name: category.name,
      userId: req.body.userId
    });

    res.status(201).json({
      message: 'Category created successfully',
      category
    });

  } catch (error) {
    next(error);
  }
});

// PUT /api/categories/:id - Update category
router.put('/:id', async (req, res, next) => {
  try {
    const { error, value } = categorySchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        error: 'Validation Error',
        message: error.details[0].message,
        details: error.details
      });
    }

    const category = await Category.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({
        error: 'Category not found',
        message: `Category with ID ${req.params.id} does not exist`
      });
    }

    await category.update(value);

    logger.info('Category updated', {
      categoryId: category.id,
      name: category.name,
      userId: req.body.userId
    });

    res.json({
      message: 'Category updated successfully',
      category
    });

  } catch (error) {
    next(error);
  }
});

// DELETE /api/categories/:id - Delete category
router.delete('/:id', async (req, res, next) => {
  try {
    const category = await Category.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({
        error: 'Category not found',
        message: `Category with ID ${req.params.id} does not exist`
      });
    }

    // Check if category has products
    const productCount = await Product.count({
      where: { categoryId: category.id }
    });

    if (productCount > 0) {
      return res.status(400).json({
        error: 'Cannot Delete Category',
        message: `Category has ${productCount} products and cannot be deleted. Consider deactivating instead.`,
        suggestion: 'Use PUT /api/categories/:id with isActive: false'
      });
    }

    await category.destroy();

    logger.info('Category deleted', {
      categoryId: category.id,
      name: category.name,
      userId: req.body.userId
    });

    res.json({
      message: 'Category deleted successfully'
    });

  } catch (error) {
    next(error);
  }
});

// GET /api/categories/low-stock - Get categories with low stock products
router.get('/low-stock', async (req, res, next) => {
  try {
    const categories = await Category.findCategoriesWithLowStock();

    res.json({
      message: 'Categories with low stock products retrieved successfully',
      categories: categories.map(category => ({
        ...category.toJSON(),
        lowStockProducts: category.products.map(product => ({
          id: product.id,
          sku: product.sku,
          name: product.name,
          quantity: product.quantity,
          minStockLevel: product.minStockLevel,
          deficit: product.minStockLevel - product.quantity
        }))
      }))
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
