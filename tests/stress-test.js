const { sequelize } = require('../src/config/database');
const { Product, Category, InventoryTransaction } = require('../src/models');
const InventoryService = require('../src/services/InventoryService');
const { ConcurrencyControl } = require('../src/utils/ConcurrencyControl');
const { logger } = require('../src/config/database');

class StressTest {
  constructor() {
    this.testResults = {
      totalTests: 0,
      passedTests: 0,
      failedTests: 0,
      errors: []
    };
  }

  /**
   * Initialize test environment
   */
  async initialize() {
    try {
      logger.info('Initializing stress test environment...');
      
      // Ensure database connection
      await sequelize.authenticate();
      
      // Run migrations
      await sequelize.sync({ force: false });
      
      // Create test category
      const [category] = await Category.findOrCreate({
        where: { name: 'Stress Test Category' },
        defaults: {
          description: 'Category for stress testing',
          isActive: true
        }
      });

      // Create test products
      const testProducts = [];
      for (let i = 1; i <= 10; i++) {
        const [product] = await Product.findOrCreate({
          where: { sku: `STRESS-TEST-${i.toString().padStart(3, '0')}` },
          defaults: {
            name: `Stress Test Product ${i}`,
            description: `Product for stress testing - ${i}`,
            categoryId: category.id,
            price: 100.00,
            cost: 50.00,
            quantity: 1000,
            minStockLevel: 10,
            maxStockLevel: 2000,
            isActive: true
          }
        });
        testProducts.push(product);
      }

      logger.info('Test environment initialized', {
        categoryId: category.id,
        productCount: testProducts.length
      });

      return { category, products: testProducts };

    } catch (error) {
      logger.error('Failed to initialize test environment', { error: error.message });
      throw error;
    }
  }

  /**
   * Test 1: Basic concurrent updates
   */
  async testConcurrentUpdates(productId, updateCount = 100) {
    logger.info('Starting concurrent updates test', { productId, updateCount });
    
    const startTime = Date.now();
    const promises = [];
    const results = { successful: 0, failed: 0, errors: [] };

    // Get initial product state
    const initialProduct = await Product.findByPk(productId);
    const initialQuantity = initialProduct.quantity;

    // Create concurrent update promises
    for (let i = 0; i < updateCount; i++) {
      const promise = (async (index) => {
        try {
          const quantity = Math.floor(Math.random() * 5) + 1;
          const transactionType = Math.random() > 0.5 ? 'IN' : 'OUT';
          
          await InventoryService.updateInventory(productId, quantity, transactionType, {
            reference: `Stress-Test-${index}`,
            userId: `test-user-${index % 5}`
          });
          
          results.successful++;
        } catch (error) {
          results.failed++;
          results.errors.push({ index, error: error.message });
        }
      })(i);
      
      promises.push(promise);
    }

    // Wait for all updates to complete
    await Promise.all(promises);

    const endTime = Date.now();
    const duration = endTime - startTime;

    // Verify final state
    const finalProduct = await Product.findByPk(productId);
    const transactions = await InventoryTransaction.findAll({
      where: { productId },
      order: [['createdAt', 'ASC']]
    });

    // Calculate expected final quantity
    let expectedQuantity = initialQuantity;
    for (const transaction of transactions) {
      if (transaction.reference && transaction.reference.startsWith('Stress-Test-')) {
        expectedQuantity += transaction.quantity;
      }
    }

    const isConsistent = finalProduct.quantity === expectedQuantity;

    const testResult = {
      testName: 'Concurrent Updates',
      duration,
      updateCount,
      successful: results.successful,
      failed: results.failed,
      initialQuantity,
      finalQuantity: finalProduct.quantity,
      expectedQuantity,
      isConsistent,
      throughput: results.successful / (duration / 1000),
      errors: results.errors.slice(0, 10) // Limit error details
    };

    logger.info('Concurrent updates test completed', testResult);
    return testResult;
  }

  /**
   * Test 2: Batch operations under load
   */
  async testBatchOperations(products, batchCount = 50) {
    logger.info('Starting batch operations test', { productCount: products.length, batchCount });
    
    const startTime = Date.now();
    const promises = [];
    const results = { successful: 0, failed: 0, errors: [] };

    for (let i = 0; i < batchCount; i++) {
      const promise = (async (batchIndex) => {
        try {
          const updates = products.map(product => ({
            productId: product.id,
            transactionType: Math.random() > 0.5 ? 'IN' : 'OUT',
            quantity: Math.floor(Math.random() * 10) + 1,
            reference: `Batch-${batchIndex}`,
            unitCost: 50.00
          }));

          await InventoryService.batchUpdateInventory(updates, {
            userId: `batch-user-${batchIndex}`,
            failOnAnyError: false
          });

          results.successful++;
        } catch (error) {
          results.failed++;
          results.errors.push({ batchIndex, error: error.message });
        }
      })(i);

      promises.push(promise);
    }

    await Promise.all(promises);

    const endTime = Date.now();
    const duration = endTime - startTime;

    const testResult = {
      testName: 'Batch Operations',
      duration,
      batchCount,
      successful: results.successful,
      failed: results.failed,
      throughput: results.successful / (duration / 1000),
      errors: results.errors.slice(0, 5)
    };

    logger.info('Batch operations test completed', testResult);
    return testResult;
  }

  /**
   * Test 3: Reservation and release operations
   */
  async testReservationOperations(products, operationCount = 100) {
    logger.info('Starting reservation operations test', { productCount: products.length, operationCount });
    
    const startTime = Date.now();
    const results = { successful: 0, failed: 0, errors: [], batchIds: [] };

    // Create reservations
    for (let i = 0; i < operationCount; i++) {
      try {
        const reservations = products.slice(0, 3).map(product => ({
          productId: product.id,
          quantity: Math.floor(Math.random() * 5) + 1,
          reference: `Reservation-${i}`
        }));

        const result = await InventoryService.reserveInventory(reservations, {
          userId: `reservation-user-${i}`
        });

        results.batchIds.push(result.batchId);
        results.successful++;
      } catch (error) {
        results.failed++;
        results.errors.push({ operation: i, error: error.message });
      }
    }

    // Release half of the reservations
    const releaseBatches = results.batchIds.slice(0, Math.floor(results.batchIds.length / 2));
    for (const batchId of releaseBatches) {
      try {
        await InventoryService.releaseReservation(batchId, {
          userId: 'release-user'
        });
      } catch (error) {
        results.errors.push({ operation: 'release', batchId, error: error.message });
      }
    }

    const endTime = Date.now();
    const duration = endTime - startTime;

    const testResult = {
      testName: 'Reservation Operations',
      duration,
      operationCount,
      successful: results.successful,
      failed: results.failed,
      reservationsMade: results.batchIds.length,
      reservationsReleased: releaseBatches.length,
      throughput: results.successful / (duration / 1000),
      errors: results.errors.slice(0, 5)
    };

    logger.info('Reservation operations test completed', testResult);
    return testResult;
  }

  /**
   * Test 4: Optimistic locking under high contention
   */
  async testOptimisticLocking(productId, updateCount = 200) {
    logger.info('Starting optimistic locking test', { productId, updateCount });
    
    const startTime = Date.now();
    const promises = [];
    const results = { successful: 0, failed: 0, retries: 0, errors: [] };

    for (let i = 0; i < updateCount; i++) {
      const promise = (async (index) => {
        try {
          await ConcurrencyControl.withRetry(async () => {
            const product = await Product.findByPk(productId);
            const newPrice = parseFloat(product.price) + (Math.random() * 10 - 5);
            
            await product.updateWithOptimisticLock({
              price: Math.max(0, newPrice).toFixed(2)
            });
          }, { maxRetries: 5 });
          
          results.successful++;
        } catch (error) {
          results.failed++;
          if (error.message.includes('optimistic lock')) {
            results.retries++;
          }
          results.errors.push({ index, error: error.message });
        }
      })(i);
      
      promises.push(promise);
    }

    await Promise.all(promises);

    const endTime = Date.now();
    const duration = endTime - startTime;

    const testResult = {
      testName: 'Optimistic Locking',
      duration,
      updateCount,
      successful: results.successful,
      failed: results.failed,
      optimisticLockFailures: results.retries,
      throughput: results.successful / (duration / 1000),
      errors: results.errors.slice(0, 5)
    };

    logger.info('Optimistic locking test completed', testResult);
    return testResult;
  }

  /**
   * Run all stress tests
   */
  async runAllTests() {
    try {
      logger.info('Starting comprehensive stress test suite...');
      
      const { category, products } = await this.initialize();
      const testResults = [];

      // Test 1: Concurrent Updates
      testResults.push(await this.testConcurrentUpdates(products[0].id, 500));

      // Test 2: Batch Operations
      testResults.push(await this.testBatchOperations(products.slice(0, 5), 100));

      // Test 3: Reservation Operations
      testResults.push(await this.testReservationOperations(products.slice(0, 3), 200));

      // Test 4: Optimistic Locking
      testResults.push(await this.testOptimisticLocking(products[1].id, 300));

      // Generate summary report
      const summary = {
        totalTests: testResults.length,
        allTestsPassed: testResults.every(test => test.isConsistent !== false),
        totalDuration: testResults.reduce((sum, test) => sum + test.duration, 0),
        averageThroughput: testResults.reduce((sum, test) => sum + test.throughput, 0) / testResults.length,
        testResults
      };

      logger.info('Stress test suite completed', summary);
      
      // Print detailed report
      this.printReport(summary);
      
      return summary;

    } catch (error) {
      logger.error('Stress test suite failed', { error: error.message });
      throw error;
    } finally {
      await sequelize.close();
    }
  }

  /**
   * Print detailed test report
   */
  printReport(summary) {
    console.log('\n' + '='.repeat(80));
    console.log('INVENTORY MANAGEMENT STRESS TEST REPORT');
    console.log('='.repeat(80));
    
    console.log(`\nOVERALL SUMMARY:`);
    console.log(`Total Tests: ${summary.totalTests}`);
    console.log(`All Tests Passed: ${summary.allTestsPassed ? 'YES' : 'NO'}`);
    console.log(`Total Duration: ${summary.totalDuration}ms`);
    console.log(`Average Throughput: ${summary.averageThroughput.toFixed(2)} ops/sec`);
    
    console.log(`\nDETAILED RESULTS:`);
    summary.testResults.forEach((test, index) => {
      console.log(`\n${index + 1}. ${test.testName}:`);
      console.log(`   Duration: ${test.duration}ms`);
      console.log(`   Successful: ${test.successful}`);
      console.log(`   Failed: ${test.failed}`);
      console.log(`   Throughput: ${test.throughput.toFixed(2)} ops/sec`);
      
      if (test.isConsistent !== undefined) {
        console.log(`   Data Consistency: ${test.isConsistent ? 'PASS' : 'FAIL'}`);
      }
      
      if (test.errors && test.errors.length > 0) {
        console.log(`   Sample Errors: ${test.errors.length} (showing first few)`);
        test.errors.slice(0, 3).forEach(error => {
          console.log(`     - ${error.error}`);
        });
      }
    });
    
    console.log('\n' + '='.repeat(80));
  }
}

// Run stress tests if this file is executed directly
if (require.main === module) {
  const stressTest = new StressTest();
  stressTest.runAllTests()
    .then(results => {
      console.log('\nStress test completed successfully!');
      process.exit(0);
    })
    .catch(error => {
      console.error('\nStress test failed:', error.message);
      process.exit(1);
    });
}

module.exports = StressTest;
