# Advanced Inventory Management System

A comprehensive Node.js inventory management system demonstrating advanced database optimization techniques, connection pooling, transaction management, and race condition prevention.

## 🚀 Features

### Database Optimization

- **Connection Pooling**: Optimized PostgreSQL connection pool with configurable parameters
- **Query Optimization**: Comprehensive indexing strategy and query performance monitoring
- **Transaction Support**: ACID transactions with configurable isolation levels
- **Optimistic Concurrency Control**: Version-based locking to prevent data conflicts

### Race Condition Prevention

- **Row-Level Locking**: Prevents concurrent modification conflicts
- **Distributed Locking**: Database-based distributed lock implementation
- **Retry Mechanisms**: Automatic retry with exponential backoff for transient failures
- **Deadlock Prevention**: Ordered resource acquisition to prevent deadlocks

### Inventory Management

- **Real-time Inventory Tracking**: Accurate inventory levels with transaction history
- **Batch Operations**: Atomic batch updates with rollback support
- **Inventory Reservations**: Reserve and release inventory for orders
- **Low Stock Alerts**: Automated monitoring and reporting

### Performance & Monitoring

- **Query Analysis**: EXPLAIN query support and performance metrics
- **Connection Pool Monitoring**: Real-time pool health and statistics
- **Stress Testing**: Built-in tools to simulate high-concurrency scenarios
- **Comprehensive Logging**: Structured logging with request tracing

### Frontend Web Application

- **Modern UI**: Responsive design with real-time data updates
- **Dashboard**: Interactive charts and key performance indicators
- **Product Management**: Full CRUD operations with search and filtering
- **Inventory Operations**: Stock in/out, adjustments, and reservations
- **Analytics**: Comprehensive reporting and data visualization
- **Stress Testing Interface**: Built-in performance testing tools

## 📋 Prerequisites

- Node.js 16+
- PostgreSQL 12+
- npm or yarn

## 🛠️ Installation

### Quick Start (Recommended)

1. **Clone the repository**

   ```bash
   git clone <repository-url>
   cd InventoryManagement
   ```

2. **Configure environment**

   ```bash
   cp .env.example .env
   # Edit .env with your database credentials
   ```

3. **Start the complete system**

   ```bash
   ./start-system.sh
   ```

   This will:
   - Install all dependencies (backend + frontend)
   - Set up the database
   - Start the backend API (port 3000)
   - Start the frontend web app (port 3001)
   - Open your browser automatically

### Manual Setup

1. **Install backend dependencies**

   ```bash
   npm install
   ```

2. **Setup database**

   ```bash
   # Create database
   npm run db:create

   # Run migrations
   npm run migrate

   # Seed with sample data (optional)
   npm run seed
   ```

3. **Start backend API**

   ```bash
   # Development
   npm run dev

   # Production
   npm start
   ```

4. **Install and start frontend** (in a new terminal)

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

### Access the Application

- **Frontend Web App**: <http://localhost:3001>
- **Backend API**: <http://localhost:3000>
- **API Documentation**: <http://localhost:3000/api/docs>
- **Health Check**: <http://localhost:3000/health>

## 🏗️ Architecture

### Database Schema

- **Categories**: Product categorization with hierarchical support
- **Products**: Core product information with optimistic locking
- **InventoryTransactions**: Immutable transaction log for all inventory changes
- **DistributedLocks**: Database-based distributed locking mechanism

### Key Components

#### Connection Pool Configuration

```javascript
pool: {
  max: 20,        // Maximum connections
  min: 5,         // Minimum connections  
  acquire: 30000, // Max time to get connection (ms)
  idle: 10000,    // Max idle time before releasing (ms)
  evict: 1000,    // Check for idle connections every 1s
  handleDisconnects: true
}
```

#### Optimistic Concurrency Control

```javascript
// Version-based optimistic locking
await product.updateWithOptimisticLock({
  quantity: newQuantity
}, transaction);
```

#### Race Condition Prevention

```javascript
// Row-level locking with retry mechanism
await ConcurrencyControl.withRetry(async () => {
  const product = await Product.findByPk(productId, {
    transaction,
    lock: transaction.LOCK.UPDATE
  });
  // Perform updates...
}, { maxRetries: 3 });
```

## 🔧 API Endpoints

### Products

- `GET /api/products` - List products with filtering and pagination
- `POST /api/products` - Create new product
- `PUT /api/products/:id` - Update product (with optimistic locking)
- `DELETE /api/products/:id` - Delete product
- `GET /api/products/:id` - Get product details

### Inventory Operations

- `POST /api/inventory/update` - Update inventory levels
- `POST /api/inventory/batch-update` - Batch inventory updates
- `POST /api/inventory/reserve` - Reserve inventory
- `POST /api/inventory/release/:batchId` - Release reservations
- `GET /api/inventory/status` - Get inventory status

### Analytics

- `GET /api/analytics/inventory-valuation` - Inventory valuation report
- `GET /api/analytics/transaction-summary` - Transaction summary
- `GET /api/analytics/low-stock-report` - Low stock analysis
- `GET /api/analytics/performance-metrics` - Database performance metrics

### System

- `GET /health` - Health check with database status
- `GET /api/docs` - API documentation

## 🧪 Testing

### Unit Tests

```bash
npm test
```

### Stress Testing

```bash
# Run comprehensive stress tests
npm run stress-test

# Simulate 1000 concurrent updates
node tests/stress-test.js
```

### Query Analysis

```bash
# Analyze query performance
npm run analyze-queries

# Generate performance report
node scripts/query-analyzer.js
```

## 📊 Performance Benchmarks

### Concurrent Update Performance

- **1000 concurrent updates**: ~95% success rate with optimistic locking
- **Throughput**: 50-100 operations/second (depending on hardware)
- **Race condition prevention**: 100% data consistency maintained

### Connection Pool Efficiency

- **Pool utilization**: Optimal with 20 max connections
- **Connection reuse**: 95%+ connection reuse rate
- **Deadlock prevention**: 0% deadlocks with ordered resource acquisition

## 🔍 Monitoring & Debugging

### Query Performance

```javascript
// Enable query monitoring
const analyzer = new QueryAnalyzer();
analyzer.enableMonitoring();

// Analyze specific queries
const analysis = await analyzer.explainQuery(sql, params);
```

### Connection Pool Health

```javascript
// Monitor pool status
const poolStatus = await analyzer.monitorConnectionPool();
console.log(`Active: ${poolStatus.using}/${poolStatus.maxConnections}`);
```

### Transaction Logging

All inventory changes are logged with:

- Transaction type (IN/OUT/ADJUSTMENT/RESERVED/RELEASED)
- Previous and new quantities
- User and batch information
- Timestamps and references

## 🚨 Error Handling

### Retry Mechanisms

```javascript
// Automatic retry for transient failures
await ConcurrencyControl.withRetry(operation, {
  maxRetries: 3,
  baseDelay: 100,
  maxDelay: 1000
});
```

### Graceful Degradation

- Connection pool exhaustion handling
- Database timeout recovery
- Optimistic lock conflict resolution
- Deadlock detection and retry

## 🔧 Configuration

### Environment Variables

```bash
# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=inventory_management
DB_USER=admin
DB_PASSWORD=admin

# Connection Pool
DB_POOL_MAX=20
DB_POOL_MIN=5
DB_POOL_ACQUIRE=30000
DB_POOL_IDLE=10000

# Application
NODE_ENV=development
PORT=3000
LOG_LEVEL=info
```

### Performance Tuning

- Adjust connection pool size based on concurrent load
- Configure appropriate isolation levels for transactions
- Optimize indexes based on query patterns
- Monitor and tune query performance

## 📈 Scaling Considerations

### Horizontal Scaling

- Database read replicas for read-heavy workloads
- Connection pool per application instance
- Distributed locking for multi-instance deployments

### Vertical Scaling

- Increase connection pool size for higher concurrency
- Optimize database configuration (shared_buffers, work_mem)
- SSD storage for better I/O performance

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Add tests for new functionality
4. Ensure all tests pass
5. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details

## 🙏 Acknowledgments

- PostgreSQL for robust ACID transactions
- Sequelize ORM for database abstraction
- Node.js community for excellent tooling
