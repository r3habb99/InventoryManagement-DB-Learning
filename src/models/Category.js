const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Category extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // A category has many products
      Category.hasMany(models.Product, {
        foreignKey: 'categoryId',
        as: 'products',
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE'
      });
    }

    /**
     * Instance method to get active products count
     */
    async getActiveProductsCount() {
      const { Product } = sequelize.models;
      return await Product.count({
        where: {
          categoryId: this.id,
          isActive: true
        }
      });
    }

    /**
     * Instance method to get total inventory value for this category
     */
    async getTotalInventoryValue() {
      const { Product } = sequelize.models;
      const products = await Product.findAll({
        where: {
          categoryId: this.id,
          isActive: true
        },
        attributes: ['quantity', 'cost']
      });

      return products.reduce((total, product) => {
        return total + (parseFloat(product.cost) * product.quantity);
      }, 0);
    }

    /**
     * Class method to find categories with low stock products
     */
    static async findCategoriesWithLowStock() {
      const { Product } = sequelize.models;
      return await Category.findAll({
        include: [{
          model: Product,
          as: 'products',
          where: sequelize.where(
            sequelize.col('products.quantity'),
            '<=',
            sequelize.col('products.min_stock_level')
          ),
          required: true
        }],
        where: {
          isActive: true
        }
      });
    }

    /**
     * Validation method
     */
    static getValidationRules() {
      return {
        name: {
          required: true,
          minLength: 2,
          maxLength: 100
        },
        description: {
          maxLength: 1000
        }
      };
    }
  }

  Category.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: {
        name: 'unique_category_name',
        msg: 'Category name must be unique'
      },
      validate: {
        notEmpty: {
          msg: 'Category name cannot be empty'
        },
        len: {
          args: [2, 100],
          msg: 'Category name must be between 2 and 100 characters'
        }
      }
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
      validate: {
        len: {
          args: [0, 1000],
          msg: 'Description cannot exceed 1000 characters'
        }
      }
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'is_active'
    }
  }, {
    sequelize,
    modelName: 'Category',
    tableName: 'Categories',
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    indexes: [
      {
        unique: true,
        fields: ['name']
      },
      {
        fields: ['is_active']
      },
      {
        fields: ['created_at']
      }
    ],
    hooks: {
      beforeValidate: (category, options) => {
        // Trim whitespace from name
        if (category.name) {
          category.name = category.name.trim();
        }
      },
      beforeDestroy: async (category, options) => {
        // Check if category has products before deletion
        const { Product } = sequelize.models;
        const productCount = await Product.count({
          where: { categoryId: category.id }
        });
        
        if (productCount > 0) {
          throw new Error('Cannot delete category that has products. Please reassign or delete products first.');
        }
      }
    }
  });

  return Category;
};
