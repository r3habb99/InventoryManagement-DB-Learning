// Debug script to isolate the inventory status issue
const { sequelize } = require('./src/config/database');

async function debugInventoryStatus() {
    try {
        console.log('🔍 Debugging inventory status issue...\n');

        // Test 1: Check database connection
        console.log('1. Testing database connection...');
        await sequelize.authenticate();
        console.log('✓ Database connection successful\n');

        // Test 2: Load models
        console.log('2. Loading models...');
        const { Product, Category } = require('./src/models');
        console.log('✓ Models loaded successfully\n');

        // Test 3: Simple Product query without associations
        console.log('3. Testing simple Product query...');
        const productCount = await Product.count();
        console.log(`✓ Found ${productCount} products\n`);

        // Test 4: Simple Category query
        console.log('4. Testing simple Category query...');
        const categoryCount = await Category.count();
        console.log(`✓ Found ${categoryCount} categories\n`);

        // Test 5: Product query with association
        console.log('5. Testing Product query with Category association...');
        const productsWithCategory = await Product.findAll({
            include: [{
                model: Category,
                as: 'category',
                attributes: ['id', 'name']
            }],
            limit: 1
        });
        console.log(`✓ Found ${productsWithCategory.length} products with category association\n`);

        if (productsWithCategory.length > 0) {
            const product = productsWithCategory[0];
            console.log('6. Testing instance methods...');
            
            // Test instance methods
            console.log(`   Product: ${product.name}`);
            console.log(`   Quantity: ${product.quantity}`);
            console.log(`   Reserved: ${product.reservedQuantity}`);
            console.log(`   Min Stock: ${product.minStockLevel}`);
            
            try {
                const available = product.getAvailableQuantity();
                console.log(`   ✓ getAvailableQuantity(): ${available}`);
            } catch (error) {
                console.log(`   ✗ getAvailableQuantity() failed: ${error.message}`);
            }
            
            try {
                const isLow = product.isLowStock();
                console.log(`   ✓ isLowStock(): ${isLow}`);
            } catch (error) {
                console.log(`   ✗ isLowStock() failed: ${error.message}`);
            }
            
            try {
                const isOut = product.isOutOfStock();
                console.log(`   ✓ isOutOfStock(): ${isOut}`);
            } catch (error) {
                console.log(`   ✗ isOutOfStock() failed: ${error.message}`);
            }
            
            try {
                const value = product.getInventoryValue();
                console.log(`   ✓ getInventoryValue(): ${value}`);
            } catch (error) {
                console.log(`   ✗ getInventoryValue() failed: ${error.message}`);
            }
        }

        // Test 6: Reproduce the exact query from InventoryService
        console.log('\n7. Testing the exact query from InventoryService...');
        const whereClause = { isActive: true };
        const products = await Product.findAll({
            where: whereClause,
            include: [{
                model: Category,
                as: 'category',
                attributes: ['id', 'name']
            }],
            order: [['name', 'ASC']],
            limit: 5
        });

        console.log(`✓ Query successful! Found ${products.length} products`);

        // Test the mapping that happens in the service
        const inventory = products.map(product => ({
            id: product.id,
            sku: product.sku,
            name: product.name,
            category: product.category.name,
            quantity: product.quantity,
            reservedQuantity: product.reservedQuantity,
            availableQuantity: product.getAvailableQuantity(),
            minStockLevel: product.minStockLevel,
            maxStockLevel: product.maxStockLevel,
            isLowStock: product.isLowStock(),
            isOutOfStock: product.isOutOfStock(),
            inventoryValue: product.getInventoryValue(),
            status: product.isOutOfStock() ? 'OUT_OF_STOCK' : 
                    product.isLowStock() ? 'LOW_STOCK' : 'IN_STOCK'
        }));

        console.log('✓ Mapping successful!');
        console.log(`✓ Sample inventory item:`, JSON.stringify(inventory[0], null, 2));

        console.log('\n🎉 All tests passed! The issue might be elsewhere.');

    } catch (error) {
        console.error('\n❌ Error occurred:', error.message);
        console.error('Stack trace:', error.stack);
    } finally {
        await sequelize.close();
        process.exit(0);
    }
}

debugInventoryStatus();
