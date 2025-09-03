"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("InventoryTransactions", {
      id: {
        allowNull: false,
        primaryKey: true,
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
      },
      productId: {
        type: Sequelize.UUID,
        allowNull: false,
        field: "product_id",
        references: {
          model: "Products",
          key: "id",
        },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
      },
      transactionType: {
        type: Sequelize.ENUM("IN", "OUT", "ADJUSTMENT", "RESERVED", "RELEASED"),
        allowNull: false,
        field: "transaction_type",
      },
      quantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
        validate: {
          notZero(value) {
            if (value === 0) {
              throw new Error("Quantity cannot be zero");
            }
          },
        },
      },
      previousQuantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
        field: "previous_quantity",
      },
      newQuantity: {
        type: Sequelize.INTEGER,
        allowNull: false,
        field: "new_quantity",
      },
      unitCost: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true,
        field: "unit_cost",
      },
      totalCost: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true,
        field: "total_cost",
      },
      reference: {
        type: Sequelize.STRING(100),
        allowNull: true,
        comment: "Reference number (PO, SO, etc.)",
      },
      notes: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      userId: {
        type: Sequelize.STRING(50),
        allowNull: true,
        field: "user_id",
        comment: "User who performed the transaction",
      },
      batchId: {
        type: Sequelize.UUID,
        allowNull: true,
        field: "batch_id",
        comment: "For grouping related transactions",
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
        field: "created_at",
      },
    });

    // Add indexes for performance optimization
    await queryInterface.addIndex("InventoryTransactions", ["product_id"], {
      name: "idx_inventory_transactions_product_id",
    });

    await queryInterface.addIndex(
      "InventoryTransactions",
      ["transaction_type"],
      {
        name: "idx_inventory_transactions_type",
      }
    );

    await queryInterface.addIndex("InventoryTransactions", ["created_at"], {
      name: "idx_inventory_transactions_created_at",
    });

    await queryInterface.addIndex("InventoryTransactions", ["reference"], {
      name: "idx_inventory_transactions_reference",
    });

    await queryInterface.addIndex("InventoryTransactions", ["user_id"], {
      name: "idx_inventory_transactions_user_id",
    });

    await queryInterface.addIndex("InventoryTransactions", ["batch_id"], {
      name: "idx_inventory_transactions_batch_id",
    });

    // Composite index for product transaction history
    await queryInterface.addIndex(
      "InventoryTransactions",
      ["product_id", "created_at"],
      {
        name: "idx_inventory_transactions_product_history",
      }
    );

    // Composite index for batch operations
    await queryInterface.addIndex(
      "InventoryTransactions",
      ["batch_id", "created_at"],
      {
        name: "idx_inventory_transactions_batch_history",
      }
    );
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable("InventoryTransactions");
  },
};
