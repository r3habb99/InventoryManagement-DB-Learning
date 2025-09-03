'use strict';

const { v4: uuidv4 } = require('uuid');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Create categories
    const categories = [
      {
        id: uuidv4(),
        name: 'Electronics',
        description: 'Electronic devices and components',
        is_active: true,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        name: 'Clothing',
        description: 'Apparel and fashion items',
        is_active: true,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        name: 'Books',
        description: 'Books and educational materials',
        is_active: true,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        name: 'Home & Garden',
        description: 'Home improvement and gardening supplies',
        is_active: true,
        created_at: new Date(),
        updated_at: new Date()
      }
    ];

    await queryInterface.bulkInsert('Categories', categories);

    // Create products
    const products = [
      // Electronics
      {
        id: uuidv4(),
        sku: 'ELEC-001',
        name: 'Wireless Bluetooth Headphones',
        description: 'High-quality wireless headphones with noise cancellation',
        category_id: categories[0].id,
        price: 199.99,
        cost: 89.99,
        quantity: 50,
        reserved_quantity: 0,
        min_stock_level: 10,
        max_stock_level: 100,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        sku: 'ELEC-002',
        name: 'Smartphone Case',
        description: 'Protective case for smartphones',
        category_id: categories[0].id,
        price: 29.99,
        cost: 12.99,
        quantity: 8, // Low stock
        reserved_quantity: 0,
        min_stock_level: 15,
        max_stock_level: 200,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        sku: 'ELEC-003',
        name: 'USB-C Cable',
        description: 'High-speed USB-C charging cable',
        category_id: categories[0].id,
        price: 19.99,
        cost: 7.99,
        quantity: 150,
        reserved_quantity: 5,
        min_stock_level: 25,
        max_stock_level: 300,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      
      // Clothing
      {
        id: uuidv4(),
        sku: 'CLOTH-001',
        name: 'Cotton T-Shirt',
        description: 'Comfortable cotton t-shirt in various sizes',
        category_id: categories[1].id,
        price: 24.99,
        cost: 9.99,
        quantity: 75,
        reserved_quantity: 10,
        min_stock_level: 20,
        max_stock_level: 150,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        sku: 'CLOTH-002',
        name: 'Denim Jeans',
        description: 'Classic blue denim jeans',
        category_id: categories[1].id,
        price: 79.99,
        cost: 35.99,
        quantity: 5, // Low stock
        reserved_quantity: 2,
        min_stock_level: 15,
        max_stock_level: 80,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      
      // Books
      {
        id: uuidv4(),
        sku: 'BOOK-001',
        name: 'JavaScript: The Good Parts',
        description: 'Programming book about JavaScript best practices',
        category_id: categories[2].id,
        price: 39.99,
        cost: 18.99,
        quantity: 25,
        reserved_quantity: 0,
        min_stock_level: 5,
        max_stock_level: 50,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        sku: 'BOOK-002',
        name: 'Database Design Fundamentals',
        description: 'Comprehensive guide to database design and optimization',
        category_id: categories[2].id,
        price: 59.99,
        cost: 27.99,
        quantity: 3, // Low stock
        reserved_quantity: 0,
        min_stock_level: 8,
        max_stock_level: 40,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      
      // Home & Garden
      {
        id: uuidv4(),
        sku: 'HOME-001',
        name: 'Garden Hose',
        description: '50ft expandable garden hose with spray nozzle',
        category_id: categories[3].id,
        price: 49.99,
        cost: 22.99,
        quantity: 30,
        reserved_quantity: 0,
        min_stock_level: 10,
        max_stock_level: 60,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      },
      {
        id: uuidv4(),
        sku: 'HOME-002',
        name: 'LED Light Bulbs (4-pack)',
        description: 'Energy-efficient LED light bulbs',
        category_id: categories[3].id,
        price: 34.99,
        cost: 15.99,
        quantity: 100,
        reserved_quantity: 0,
        min_stock_level: 20,
        max_stock_level: 200,
        is_active: true,
        version: 0,
        created_at: new Date(),
        updated_at: new Date()
      }
    ];

    await queryInterface.bulkInsert('Products', products);

    // Create some sample inventory transactions
    const transactions = [];
    const transactionTypes = ['IN', 'OUT', 'ADJUSTMENT'];
    
    products.forEach((product, index) => {
      // Create 3-5 transactions per product
      const transactionCount = 3 + Math.floor(Math.random() * 3);
      
      for (let i = 0; i < transactionCount; i++) {
        const transactionType = transactionTypes[Math.floor(Math.random() * transactionTypes.length)];
        let quantity = Math.floor(Math.random() * 20) + 1;
        
        if (transactionType === 'OUT') {
          quantity = -quantity;
        } else if (transactionType === 'ADJUSTMENT') {
          quantity = Math.random() > 0.5 ? quantity : -quantity;
        }
        
        const createdAt = new Date();
        createdAt.setDate(createdAt.getDate() - Math.floor(Math.random() * 30)); // Random date within last 30 days
        
        transactions.push({
          id: uuidv4(),
          product_id: product.id,
          transaction_type: transactionType,
          quantity: quantity,
          previous_quantity: product.quantity - quantity,
          new_quantity: product.quantity,
          unit_cost: transactionType === 'IN' ? product.cost : null,
          total_cost: transactionType === 'IN' ? product.cost * Math.abs(quantity) : null,
          reference: `SEED-${transactionType}-${index}-${i}`,
          notes: `Sample ${transactionType.toLowerCase()} transaction for seeding`,
          user_id: 'seed-user',
          batch_id: Math.random() > 0.7 ? uuidv4() : null,
          created_at: createdAt
        });
      }
    });

    await queryInterface.bulkInsert('InventoryTransactions', transactions);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete('InventoryTransactions', null, {});
    await queryInterface.bulkDelete('Products', null, {});
    await queryInterface.bulkDelete('Categories', null, {});
  }
};
