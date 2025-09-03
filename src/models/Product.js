const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Product extends Model {
    /**
     * Helper method for defining associations.
     */
    static associate(models) {
      // A product belongs to a category
      Product.belongsTo(models.Category, {
        foreignKey: 'categoryId',
        as: 'category',
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE'
      });

      // A product has many inventory transactions
      Product.hasMany(models.InventoryTransaction, {
        foreignKey: 'productId',
        as: 'transactions',
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE'
      });
    }

    /**
     * Instance method to check if product is low stock
     */
    isLowStock() {
      return this.quantity <= this.minStockLevel;
    }

    /**
     * Instance method to check if product is out of stock
     */
    isOutOfStock() {
      return this.quantity <= 0;
    }

    /**
     * Instance method to get available quantity (total - reserved)
     */
    getAvailableQuantity() {
      return Math.max(0, this.quantity - this.reservedQuantity);
    }

    /**
     * Instance method to calculate inventory value
     */
    getInventoryValue() {
      return parseFloat(this.cost) * this.quantity;
    }

    /**
     * Instance method to calculate potential profit
     */
    getPotentialProfit() {
      return (parseFloat(this.price) - parseFloat(this.cost)) * this.quantity;
    }

    /**
     * Class method to find low stock products
     */
    static async findLowStockProducts(limit = 50) {
      return await Product.findAll({
        where: sequelize.where(
          sequelize.col('quantity'),
          '<=',
          sequelize.col('min_stock_level')
        ),
        include: [{
          model: sequelize.models.Category,
          as: 'category',
          attributes: ['id', 'name']
        }],
        order: [
          [sequelize.literal('quantity - min_stock_level'), 'ASC'],
          ['updated_at', 'DESC']
        ],
        limit
      });
    }

    /**
     * Class method to find products by category
     */
    static async findByCategory(categoryId, options = {}) {
      return await Product.findAll({
        where: {
          categoryId,
          isActive: options.activeOnly !== false
        },
        include: options.includeCategory ? [{
          model: sequelize.models.Category,
          as: 'category'
        }] : [],
        order: options.order || [['name', 'ASC']],
        limit: options.limit,
        offset: options.offset
      });
    }

    /**
     * Class method for inventory valuation
     */
    static async getInventoryValuation() {
      const result = await Product.findAll({
        attributes: [
          [sequelize.fn('SUM', sequelize.literal('quantity * cost')), 'totalCost'],
          [sequelize.fn('SUM', sequelize.literal('quantity * price')), 'totalValue'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'totalProducts'],
          [sequelize.fn('SUM', sequelize.col('quantity')), 'totalQuantity']
        ],
        where: {
          isActive: true
        },
        raw: true
      });

      return result[0];
    }

    /**
     * Instance method for optimistic locking update
     */
    async updateWithOptimisticLock(updates, transaction = null) {
      const currentVersion = this.version;
      const updateData = {
        ...updates,
        version: currentVersion + 1
      };

      const [affectedRows] = await Product.update(updateData, {
        where: {
          id: this.id,
          version: currentVersion
        },
        transaction
      });

      if (affectedRows === 0) {
        throw new Error('Optimistic lock failed: Product was modified by another process');
      }

      // Reload the instance with new data
      await this.reload({ transaction });
      return this;
    }
  }

  Product.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false
    },
    sku: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: {
        name: 'unique_product_sku',
        msg: 'SKU must be unique'
      },
      validate: {
        notEmpty: {
          msg: 'SKU cannot be empty'
        },
        len: {
          args: [3, 50],
          msg: 'SKU must be between 3 and 50 characters'
        }
      }
    },
    name: {
      type: DataTypes.STRING(200),
      allowNull: false,
      validate: {
        notEmpty: {
          msg: 'Product name cannot be empty'
        },
        len: {
          args: [2, 200],
          msg: 'Product name must be between 2 and 200 characters'
        }
      }
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    categoryId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: 'category_id',
      validate: {
        notEmpty: {
          msg: 'Category is required'
        }
      }
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      validate: {
        min: {
          args: [0],
          msg: 'Price must be greater than or equal to 0'
        }
      }
    },
    cost: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      validate: {
        min: {
          args: [0],
          msg: 'Cost must be greater than or equal to 0'
        }
      }
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: {
        min: {
          args: [0],
          msg: 'Quantity must be greater than or equal to 0'
        }
      }
    },
    reservedQuantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'reserved_quantity',
      validate: {
        min: {
          args: [0],
          msg: 'Reserved quantity must be greater than or equal to 0'
        }
      }
    },
    minStockLevel: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'min_stock_level',
      validate: {
        min: {
          args: [0],
          msg: 'Minimum stock level must be greater than or equal to 0'
        }
      }
    },
    maxStockLevel: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'max_stock_level',
      validate: {
        min: {
          args: [0],
          msg: 'Maximum stock level must be greater than or equal to 0'
        }
      }
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'is_active'
    },
    version: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    }
  }, {
    sequelize,
    modelName: 'Product',
    tableName: 'Products',
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    indexes: [
      { unique: true, fields: ['sku'] },
      { fields: ['category_id'] },
      { fields: ['name'] },
      { fields: ['is_active'] },
      { fields: ['quantity'] },
      { fields: ['min_stock_level'] },
      { fields: ['quantity', 'min_stock_level', 'is_active'] },
      { fields: ['id', 'version'] }
    ],
    hooks: {
      beforeValidate: (product, options) => {
        // Trim whitespace and convert SKU to uppercase
        if (product.sku) {
          product.sku = product.sku.trim().toUpperCase();
        }
        if (product.name) {
          product.name = product.name.trim();
        }
      },
      beforeUpdate: (product, options) => {
        // Validate reserved quantity doesn't exceed total quantity
        if (product.reservedQuantity > product.quantity) {
          throw new Error('Reserved quantity cannot exceed total quantity');
        }
        
        // Validate max stock level is greater than min stock level
        if (product.maxStockLevel && product.maxStockLevel < product.minStockLevel) {
          throw new Error('Maximum stock level must be greater than minimum stock level');
        }
      }
    }
  });

  return Product;
};
