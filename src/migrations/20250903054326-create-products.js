"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("Products", {
      id: {
        allowNull: false,
        primaryKey: true,
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
      },
      sku: {
        type: Sequelize.STRING(50),
        allowNull: false,
        unique: true,
      },
      name: {
        type: Sequelize.STRING(200),
        allowNull: false,
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      categoryId: {
        type: Sequelize.UUID,
        allowNull: false,
        field: "category_id",
        references: {
          model: "Categories",
          key: "id",
        },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
      },
      price: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        validate: {
          min: 0,
        },
      },
      cost: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        validate: {
          min: 0,
        },
      },
      quantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
        validate: {
          min: 0,
        },
      },
      reservedQuantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: "reserved_quantity",
        validate: {
          min: 0,
        },
      },
      minStockLevel: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: "min_stock_level",
        validate: {
          min: 0,
        },
      },
      maxStockLevel: {
        type: Sequelize.INTEGER,
        allowNull: true,
        field: "max_stock_level",
        validate: {
          min: 0,
        },
      },
      isActive: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: "is_active",
      },
      version: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
        comment: "For optimistic concurrency control",
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
        field: "created_at",
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
        field: "updated_at",
      },
    });

    // Add indexes for performance optimization
    await queryInterface.addIndex("Products", ["sku"], {
      name: "idx_products_sku",
      unique: true,
    });

    await queryInterface.addIndex("Products", ["category_id"], {
      name: "idx_products_category_id",
    });

    await queryInterface.addIndex("Products", ["name"], {
      name: "idx_products_name",
    });

    await queryInterface.addIndex("Products", ["is_active"], {
      name: "idx_products_is_active",
    });

    await queryInterface.addIndex("Products", ["quantity"], {
      name: "idx_products_quantity",
    });

    await queryInterface.addIndex("Products", ["min_stock_level"], {
      name: "idx_products_min_stock_level",
    });

    // Composite index for low stock queries
    await queryInterface.addIndex(
      "Products",
      ["quantity", "min_stock_level", "is_active"],
      {
        name: "idx_products_low_stock",
      }
    );

    // Index for version-based optimistic locking
    await queryInterface.addIndex("Products", ["id", "version"], {
      name: "idx_products_id_version",
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable("Products");
  },
};
