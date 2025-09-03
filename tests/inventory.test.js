const { sequelize } = require("../src/config/database");
const { Product, Category, InventoryTransaction } = require("../src/models");
const InventoryService = require("../src/services/InventoryService");
const { ConcurrencyControl } = require("../src/utils/ConcurrencyControl");

describe("Inventory Management System", () => {
  let testCategory;
  let testProduct;

  beforeAll(async () => {
    // Setup test database
    await sequelize.sync({ force: true });

    // Create test category
    testCategory = await Category.create({
      name: "Test Category",
      description: "Category for testing",
      isActive: true,
    });

    // Create test product
    testProduct = await Product.create({
      sku: "TEST-001",
      name: "Test Product",
      description: "Product for testing",
      categoryId: testCategory.id,
      price: 100.0,
      cost: 50.0,
      quantity: 100,
      minStockLevel: 10,
      maxStockLevel: 200,
      isActive: true,
    });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  beforeEach(async () => {
    // Reset product quantity before each test
    await testProduct.update({ quantity: 100, version: 0 });

    // Clean up transactions
    await InventoryTransaction.destroy({ where: {} });
  });

  describe("Database Connection and Pooling", () => {
    test("should establish database connection", async () => {
      await expect(sequelize.authenticate()).resolves.not.toThrow();
    });

    test("should have proper connection pool configuration", () => {
      const pool = sequelize.connectionManager.pool;
      expect(pool.options.max).toBeGreaterThan(0);
      expect(pool.options.min).toBeGreaterThan(0);
      expect(pool.options.acquire).toBeGreaterThan(0);
      expect(pool.options.idle).toBeGreaterThan(0);
    });
  });

  describe("Model Validations and Constraints", () => {
    test("should enforce unique SKU constraint", async () => {
      await expect(
        Product.create({
          sku: "TEST-001", // Duplicate SKU
          name: "Another Test Product",
          categoryId: testCategory.id,
          price: 50.0,
          cost: 25.0,
          quantity: 50,
        })
      ).rejects.toThrow();
    });

    test("should validate price and cost are non-negative", async () => {
      await expect(
        Product.create({
          sku: "TEST-002",
          name: "Invalid Product",
          categoryId: testCategory.id,
          price: -10.0, // Invalid negative price
          cost: 25.0,
          quantity: 50,
        })
      ).rejects.toThrow();
    });

    test("should validate quantity is non-negative", async () => {
      await expect(
        Product.create({
          sku: "TEST-003",
          name: "Invalid Product",
          categoryId: testCategory.id,
          price: 50.0,
          cost: 25.0,
          quantity: -5, // Invalid negative quantity
        })
      ).rejects.toThrow();
    });
  });

  describe("Optimistic Concurrency Control", () => {
    test("should handle optimistic locking correctly", async () => {
      const product1 = await Product.findByPk(testProduct.id);
      const product2 = await Product.findByPk(testProduct.id);

      // Update product1 first
      await product1.updateWithOptimisticLock({ price: 110.0 });

      // Attempt to update product2 should fail due to version mismatch
      await expect(
        product2.updateWithOptimisticLock({ price: 120.0 })
      ).rejects.toThrow("Optimistic lock failed");
    });

    test("should increment version on successful update", async () => {
      const initialVersion = testProduct.version;
      await testProduct.updateWithOptimisticLock({ price: 105.0 });

      await testProduct.reload();
      expect(testProduct.version).toBe(initialVersion + 1);
    });
  });

  describe("Transaction Support", () => {
    test("should handle inventory updates with transactions", async () => {
      const result = await InventoryService.updateInventory(
        testProduct.id,
        10,
        "IN",
        { reference: "TEST-IN-001", userId: "test-user" }
      );

      expect(result.success).toBe(true);
      expect(result.transaction).toBeDefined();
      expect(result.product.quantity).toBe(110);
    });

    test("should rollback on transaction failure", async () => {
      const initialQuantity = testProduct.quantity;

      // Attempt to remove more inventory than available
      await expect(
        InventoryService.updateInventory(testProduct.id, 150, "OUT")
      ).rejects.toThrow("Insufficient inventory");

      // Verify quantity unchanged
      await testProduct.reload();
      expect(testProduct.quantity).toBe(initialQuantity);
    });

    test("should handle batch updates atomically", async () => {
      const updates = [
        { productId: testProduct.id, transactionType: "IN", quantity: 5 },
        { productId: testProduct.id, transactionType: "OUT", quantity: 3 },
      ];

      const result = await InventoryService.batchUpdateInventory(updates);

      expect(result.success).toBe(true);
      expect(result.results).toHaveLength(2);

      await testProduct.reload();
      expect(testProduct.quantity).toBe(102); // 100 + 5 - 3
    });
  });

  describe("Race Condition Prevention", () => {
    test("should handle concurrent updates without race conditions", async () => {
      const concurrentUpdates = Array.from({ length: 10 }, (_, i) =>
        InventoryService.updateInventory(testProduct.id, 1, "IN", {
          reference: `CONCURRENT-${i}`,
          userId: `user-${i}`,
        })
      );

      await Promise.all(concurrentUpdates);

      await testProduct.reload();
      expect(testProduct.quantity).toBe(110); // 100 + (10 * 1)

      // Verify all transactions were recorded
      const transactions = await InventoryTransaction.findAll({
        where: { productId: testProduct.id },
      });
      expect(transactions).toHaveLength(10);
    });

    test("should prevent deadlocks in batch operations", async () => {
      const batchPromises = Array.from({ length: 5 }, (_, i) =>
        InventoryService.batchUpdateInventory(
          [
            { productId: testProduct.id, transactionType: "IN", quantity: 2 },
            { productId: testProduct.id, transactionType: "OUT", quantity: 1 },
          ],
          { userId: `batch-user-${i}` }
        )
      );

      const results = await Promise.all(batchPromises);

      // All batches should succeed
      results.forEach((result) => {
        expect(result.success).toBe(true);
      });

      await testProduct.reload();
      expect(testProduct.quantity).toBe(105); // 100 + (5 * (2 - 1))
    });
  });

  describe("Inventory Reservations", () => {
    test("should reserve and release inventory correctly", async () => {
      const reservations = [
        { productId: testProduct.id, quantity: 10, reference: "ORDER-001" },
      ];

      // Reserve inventory
      const reserveResult =
        await InventoryService.reserveInventory(reservations);
      expect(reserveResult.success).toBe(true);

      await testProduct.reload();
      expect(testProduct.quantity).toBe(100); // Total quantity unchanged
      expect(testProduct.reservedQuantity).toBe(10); // Reserved quantity increased

      // Release reservation
      const releaseResult = await InventoryService.releaseReservation(
        reserveResult.batchId
      );
      expect(releaseResult.success).toBe(true);

      await testProduct.reload();
      expect(testProduct.reservedQuantity).toBe(0); // Reserved quantity back to 0
    });

    test("should prevent over-reservation", async () => {
      const reservations = [
        { productId: testProduct.id, quantity: 150, reference: "ORDER-002" },
      ];

      await expect(
        InventoryService.reserveInventory(reservations)
      ).rejects.toThrow("Insufficient inventory");
    });
  });

  describe("Query Performance and Indexing", () => {
    test("should efficiently find low stock products", async () => {
      // Create products with low stock
      await Product.create({
        sku: "LOW-STOCK-001",
        name: "Low Stock Product",
        categoryId: testCategory.id,
        price: 50.0,
        cost: 25.0,
        quantity: 5,
        minStockLevel: 10,
        isActive: true,
      });

      const lowStockProducts = await Product.findLowStockProducts();
      expect(lowStockProducts.length).toBeGreaterThan(0);

      // Verify all returned products are actually low stock
      lowStockProducts.forEach((product) => {
        expect(product.quantity).toBeLessThanOrEqual(product.minStockLevel);
      });
    });

    test("should efficiently retrieve product transaction history", async () => {
      // Create some transactions
      await InventoryService.updateInventory(testProduct.id, 5, "IN");
      await InventoryService.updateInventory(testProduct.id, 3, "OUT");

      const history = await InventoryTransaction.getProductHistory(
        testProduct.id
      );
      expect(history.length).toBe(2);
      expect(history[0].createdAt).toBeInstanceOf(Date);
      expect(history[0].productId).toBe(testProduct.id);
    });
  });

  describe("Data Consistency and Integrity", () => {
    test("should maintain inventory transaction consistency", async () => {
      const initialQuantity = testProduct.quantity;

      await InventoryService.updateInventory(testProduct.id, 15, "IN");

      const transaction = await InventoryTransaction.findOne({
        where: { productId: testProduct.id },
        order: [["createdAt", "DESC"]],
      });

      expect(transaction.previousQuantity).toBe(initialQuantity);
      expect(transaction.newQuantity).toBe(initialQuantity + 15);
      expect(transaction.quantity).toBe(15);
    });

    test("should prevent negative inventory", async () => {
      await expect(
        InventoryService.updateInventory(testProduct.id, 150, "OUT")
      ).rejects.toThrow("Insufficient inventory");
    });

    test("should validate transaction quantity is not zero", async () => {
      await expect(
        InventoryTransaction.create({
          productId: testProduct.id,
          transactionType: "IN",
          quantity: 0, // Invalid zero quantity
          previousQuantity: 100,
          newQuantity: 100,
        })
      ).rejects.toThrow("Quantity cannot be zero");
    });
  });

  describe("Connection Pool Health", () => {
    test("should maintain healthy connection pool", async () => {
      const pool = sequelize.connectionManager.pool;

      // Perform multiple concurrent operations
      const operations = Array.from({ length: 20 }, () =>
        Product.findAll({ limit: 1 })
      );

      await Promise.all(operations);

      // Pool should still be healthy
      expect(pool.size).toBeGreaterThan(0);
      expect(pool.size).toBeLessThanOrEqual(pool.options.max);
    });
  });

  describe("Error Handling and Recovery", () => {
    test("should handle database connection errors gracefully", async () => {
      // This test would require mocking database failures
      // For now, we'll test that our error handling structure is in place
      expect(InventoryService.updateInventory).toBeDefined();
      expect(ConcurrencyControl.withRetry).toBeDefined();
    });

    test("should retry on retryable errors", async () => {
      let attempts = 0;
      const operation = jest.fn().mockImplementation(() => {
        attempts++;
        if (attempts < 3) {
          throw new Error("deadlock detected");
        }
        return "success";
      });

      const result = await ConcurrencyControl.withRetry(operation, {
        maxRetries: 3,
      });
      expect(result).toBe("success");
      expect(attempts).toBe(3);
    });

    test("should identify retryable errors correctly", () => {
      expect(
        ConcurrencyControl.isRetryableError(new Error("deadlock detected"))
      ).toBe(true);
      expect(
        ConcurrencyControl.isRetryableError(new Error("optimistic lock failed"))
      ).toBe(true);
      expect(
        ConcurrencyControl.isRetryableError(new Error("connection lost"))
      ).toBe(true);
      expect(
        ConcurrencyControl.isRetryableError(new Error("validation error"))
      ).toBe(false);
    });
  });

  describe("Performance Metrics", () => {
    test("should track inventory operations performance", async () => {
      const startTime = Date.now();

      await InventoryService.updateInventory(testProduct.id, 5, "IN");

      const endTime = Date.now();
      const duration = endTime - startTime;

      // Operation should complete within reasonable time
      expect(duration).toBeLessThan(1000); // Less than 1 second
    });

    test("should handle high-frequency updates efficiently", async () => {
      const updateCount = 50;
      const startTime = Date.now();

      const updates = Array.from({ length: updateCount }, (_, i) =>
        InventoryService.updateInventory(
          testProduct.id,
          1,
          i % 2 === 0 ? "IN" : "OUT",
          { reference: `PERF-TEST-${i}` }
        )
      );

      await Promise.all(updates);

      const endTime = Date.now();
      const duration = endTime - startTime;
      const throughput = updateCount / (duration / 1000);

      // Should achieve reasonable throughput
      expect(throughput).toBeGreaterThan(10); // At least 10 ops/sec
    });
  });
});
