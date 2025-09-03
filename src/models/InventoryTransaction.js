const { Model, Op } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class InventoryTransaction extends Model {
    /**
     * Helper method for defining associations.
     */
    static associate(models) {
      // An inventory transaction belongs to a product
      InventoryTransaction.belongsTo(models.Product, {
        foreignKey: "productId",
        as: "product",
        onDelete: "RESTRICT",
        onUpdate: "CASCADE",
      });
    }

    /**
     * Instance method to check if transaction increases inventory
     */
    isInboundTransaction() {
      return (
        ["IN", "ADJUSTMENT"].includes(this.transactionType) && this.quantity > 0
      );
    }

    /**
     * Instance method to check if transaction decreases inventory
     */
    isOutboundTransaction() {
      return (
        ["OUT", "ADJUSTMENT"].includes(this.transactionType) &&
        this.quantity < 0
      );
    }

    /**
     * Instance method to get transaction impact
     */
    getImpact() {
      const impact = this.newQuantity - this.previousQuantity;
      return {
        quantityChange: impact,
        direction: impact > 0 ? "increase" : "decrease",
        magnitude: Math.abs(impact),
      };
    }

    /**
     * Class method to get transaction history for a product
     */
    static async getProductHistory(productId, options = {}) {
      const whereClause = { productId };

      if (options.startDate) {
        whereClause.created_at = {
          [Op.gte]: options.startDate,
        };
      }

      if (options.endDate) {
        whereClause.created_at = {
          ...whereClause.created_at,
          [Op.lte]: options.endDate,
        };
      }

      return await InventoryTransaction.findAll({
        where: whereClause,
        include: options.includeProduct
          ? [
              {
                model: sequelize.models.Product,
                as: "product",
                attributes: ["id", "sku", "name"],
              },
            ]
          : [],
        order: [["created_at", "DESC"]],
        limit: options.limit || 100,
        offset: options.offset || 0,
      });
    }

    /**
     * Class method to get transactions by batch
     */
    static async getByBatch(batchId) {
      return await InventoryTransaction.findAll({
        where: { batchId },
        include: [
          {
            model: sequelize.models.Product,
            as: "product",
            attributes: ["id", "sku", "name"],
          },
        ],
        order: [["createdAt", "ASC"]],
      });
    }

    /**
     * Class method to get inventory movement summary
     */
    static async getMovementSummary(startDate, endDate, productId = null) {
      const whereClause = {
        created_at: {
          [Op.between]: [startDate, endDate],
        },
      };

      if (productId) {
        whereClause.productId = productId;
      }

      const summary = await InventoryTransaction.findAll({
        attributes: [
          "transactionType",
          [sequelize.fn("COUNT", sequelize.col("id")), "transactionCount"],
          [
            sequelize.fn("SUM", sequelize.literal("ABS(quantity)")),
            "totalQuantity",
          ],
          [
            sequelize.fn("SUM", sequelize.literal("COALESCE(total_cost, 0)")),
            "totalValue",
          ],
        ],
        where: whereClause,
        group: ["transactionType"],
        raw: true,
      });

      return summary;
    }

    /**
     * Class method to create transaction with automatic calculations
     */
    static async createTransaction(data, transaction = null) {
      const { Product } = sequelize.models;

      // Get current product state
      const product = await Product.findByPk(data.productId, {
        transaction,
        lock: transaction ? transaction.LOCK.UPDATE : false,
      });

      if (!product) {
        throw new Error("Product not found");
      }

      // Calculate new quantity based on transaction type
      let newQuantity = product.quantity;
      let quantityChange = data.quantity;

      switch (data.transactionType) {
        case "IN":
          newQuantity += Math.abs(quantityChange);
          quantityChange = Math.abs(quantityChange);
          break;
        case "OUT":
          newQuantity -= Math.abs(quantityChange);
          quantityChange = -Math.abs(quantityChange);
          if (newQuantity < 0) {
            throw new Error("Insufficient inventory for outbound transaction");
          }
          break;
        case "ADJUSTMENT":
          // For adjustments, quantity can be positive or negative
          newQuantity += quantityChange;
          if (newQuantity < 0) {
            throw new Error("Adjustment would result in negative inventory");
          }
          break;
        case "RESERVED":
          // Reserve inventory (doesn't change total quantity, but increases reserved)
          if (
            product.quantity - product.reservedQuantity <
            Math.abs(quantityChange)
          ) {
            throw new Error("Insufficient available inventory for reservation");
          }
          newQuantity = product.quantity; // Quantity stays the same
          quantityChange = 0; // No change to total quantity
          break;
        case "RELEASED":
          // Release reserved inventory
          if (product.reservedQuantity < Math.abs(quantityChange)) {
            throw new Error("Cannot release more than reserved quantity");
          }
          newQuantity = product.quantity; // Quantity stays the same
          quantityChange = 0; // No change to total quantity
          break;
        default:
          throw new Error("Invalid transaction type");
      }

      // Calculate total cost if unit cost is provided
      let totalCost = null;
      if (data.unitCost) {
        totalCost = parseFloat(data.unitCost) * Math.abs(data.quantity);
      }

      // Create the transaction record
      const transactionData = {
        ...data,
        quantity: quantityChange,
        previousQuantity: product.quantity,
        newQuantity: newQuantity,
        totalCost: totalCost,
        batchId: data.batchId || null,
      };

      const inventoryTransaction = await InventoryTransaction.create(
        transactionData,
        { transaction }
      );

      // Update product quantity
      if (["IN", "OUT", "ADJUSTMENT"].includes(data.transactionType)) {
        await product.updateWithOptimisticLock(
          {
            quantity: newQuantity,
          },
          transaction
        );
      }

      // Update reserved quantity for RESERVED/RELEASED transactions
      if (data.transactionType === "RESERVED") {
        await product.updateWithOptimisticLock(
          {
            reservedQuantity:
              product.reservedQuantity + Math.abs(data.quantity),
          },
          transaction
        );
      } else if (data.transactionType === "RELEASED") {
        await product.updateWithOptimisticLock(
          {
            reservedQuantity:
              product.reservedQuantity - Math.abs(data.quantity),
          },
          transaction
        );
      }

      return inventoryTransaction;
    }
  }

  InventoryTransaction.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      productId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: "product_id",
      },
      transactionType: {
        type: DataTypes.ENUM("IN", "OUT", "ADJUSTMENT", "RESERVED", "RELEASED"),
        allowNull: false,
        field: "transaction_type",
        validate: {
          isIn: {
            args: [["IN", "OUT", "ADJUSTMENT", "RESERVED", "RELEASED"]],
            msg: "Transaction type must be one of: IN, OUT, ADJUSTMENT, RESERVED, RELEASED",
          },
        },
      },
      quantity: {
        type: DataTypes.INTEGER,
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
        type: DataTypes.INTEGER,
        allowNull: false,
        field: "previous_quantity",
      },
      newQuantity: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: "new_quantity",
      },
      unitCost: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        field: "unit_cost",
        validate: {
          min: {
            args: [0],
            msg: "Unit cost must be greater than or equal to 0",
          },
        },
      },
      totalCost: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        field: "total_cost",
        validate: {
          min: {
            args: [0],
            msg: "Total cost must be greater than or equal to 0",
          },
        },
      },
      reference: {
        type: DataTypes.STRING(100),
        allowNull: true,
        validate: {
          len: {
            args: [0, 100],
            msg: "Reference cannot exceed 100 characters",
          },
        },
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      userId: {
        type: DataTypes.STRING(50),
        allowNull: true,
        field: "user_id",
      },
      batchId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: "batch_id",
      },
    },
    {
      sequelize,
      modelName: "InventoryTransaction",
      tableName: "InventoryTransactions",
      underscored: true,
      timestamps: true,
      createdAt: "created_at",
      updatedAt: false, // Transactions are immutable
      indexes: [
        { fields: ["product_id"] },
        { fields: ["transaction_type"] },
        { fields: ["created_at"] },
        { fields: ["reference"] },
        { fields: ["user_id"] },
        { fields: ["batch_id"] },
        { fields: ["product_id", "created_at"] },
        { fields: ["batch_id", "created_at"] },
      ],
      hooks: {
        beforeCreate: (transaction, options) => {
          // Ensure quantity is not zero
          if (transaction.quantity === 0) {
            throw new Error("Transaction quantity cannot be zero");
          }

          // Validate quantity consistency
          const expectedNewQuantity =
            transaction.previousQuantity + transaction.quantity;
          if (
            transaction.newQuantity !== expectedNewQuantity &&
            !["RESERVED", "RELEASED"].includes(transaction.transactionType)
          ) {
            throw new Error("Quantity calculation is inconsistent");
          }
        },
      },
    }
  );

  return InventoryTransaction;
};
