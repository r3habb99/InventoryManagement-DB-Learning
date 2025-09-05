const express = require("express");
const { Product, Category, InventoryTransaction } = require("../models");
const { sequelize } = require("../config/database");
const QueryAnalyzer = require("../../scripts/query-analyzer");

const router = express.Router();

// GET /api/analytics/inventory-valuation - Get inventory valuation
router.get("/inventory-valuation", async (req, res, next) => {
  try {
    const valuation = await Product.getInventoryValuation();

    // Get valuation by category
    const categoryValuation = await sequelize.query(
      `
      SELECT 
        c.id,
        c.name as category_name,
        COUNT(p.id) as product_count,
        COALESCE(SUM(p.quantity), 0) as total_quantity,
        COALESCE(SUM(p.quantity * p.cost), 0) as total_cost_value,
        COALESCE(SUM(p.quantity * p.price), 0) as total_retail_value,
        COALESCE(SUM(p.quantity * (p.price - p.cost)), 0) as potential_profit
      FROM "Categories" c
      LEFT JOIN "Products" p ON c.id = p.category_id AND p.is_active = true
      WHERE c.is_active = true
      GROUP BY c.id, c.name
      ORDER BY total_cost_value DESC
    `,
      {
        type: sequelize.QueryTypes.SELECT,
      }
    );

    res.json({
      overall: {
        totalProducts: parseInt(valuation.totalProducts) || 0,
        totalQuantity: parseInt(valuation.totalQuantity) || 0,
        totalCostValue: parseFloat(valuation.totalCost) || 0,
        totalRetailValue: parseFloat(valuation.totalValue) || 0,
        potentialProfit:
          (parseFloat(valuation.totalValue) || 0) -
          (parseFloat(valuation.totalCost) || 0),
      },
      byCategory: categoryValuation.map((cat) => ({
        categoryId: cat.id,
        categoryName: cat.category_name,
        productCount: parseInt(cat.product_count),
        totalQuantity: parseInt(cat.total_quantity),
        totalCostValue: parseFloat(cat.total_cost_value),
        totalRetailValue: parseFloat(cat.total_retail_value),
        potentialProfit: parseFloat(cat.potential_profit),
      })),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/analytics/transaction-summary - Get transaction summary
router.get("/transaction-summary", async (req, res, next) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const summary = await InventoryTransaction.getMovementSummary(
      startDate,
      new Date(),
      req.query.productId
    );

    // Get daily transaction counts
    const dailyStats = await sequelize.query(
      `
      SELECT 
        DATE(created_at) as date,
        transaction_type,
        COUNT(*) as transaction_count,
        SUM(ABS(quantity)) as total_quantity
      FROM "InventoryTransactions"
      WHERE created_at >= :startDate
      ${req.query.productId ? "AND product_id = :productId" : ""}
      GROUP BY DATE(created_at), transaction_type
      ORDER BY date DESC, transaction_type
    `,
      {
        replacements: {
          startDate: startDate.toISOString(),
          productId: req.query.productId,
        },
        type: sequelize.QueryTypes.SELECT,
      }
    );

    res.json({
      period: {
        startDate: startDate.toISOString(),
        endDate: new Date().toISOString(),
        days,
      },
      summary: summary.map((s) => ({
        transactionType: s.transactionType,
        transactionCount: parseInt(s.transactionCount),
        totalQuantity: parseInt(s.totalQuantity),
        totalValue: parseFloat(s.totalValue) || 0,
      })),
      dailyStats: dailyStats.map((stat) => ({
        date: stat.date,
        transactionType: stat.transaction_type,
        transactionCount: parseInt(stat.transaction_count),
        totalQuantity: parseInt(stat.total_quantity),
      })),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/analytics/low-stock-report - Get low stock report
router.get("/low-stock-report", async (req, res, next) => {
  try {
    const lowStockProducts = await Product.findLowStockProducts(100);

    // Group by category
    const byCategory = {};
    lowStockProducts.forEach((product) => {
      const categoryName = product.category.name;
      if (!byCategory[categoryName]) {
        byCategory[categoryName] = {
          categoryName,
          products: [],
          totalProducts: 0,
          totalDeficit: 0,
        };
      }

      const deficit = product.minStockLevel - product.quantity;
      byCategory[categoryName].products.push({
        id: product.id,
        sku: product.sku,
        name: product.name,
        quantity: product.quantity,
        minStockLevel: product.minStockLevel,
        deficit,
        estimatedCost: deficit * parseFloat(product.cost),
      });

      byCategory[categoryName].totalProducts++;
      byCategory[categoryName].totalDeficit += deficit;
    });

    const categoryReports = Object.values(byCategory).map((cat) => ({
      ...cat,
      totalEstimatedCost: cat.products.reduce(
        (sum, p) => sum + p.estimatedCost,
        0
      ),
    }));

    res.json({
      summary: {
        totalLowStockProducts: lowStockProducts.length,
        categoriesAffected: Object.keys(byCategory).length,
        totalDeficit: categoryReports.reduce(
          (sum, cat) => sum + cat.totalDeficit,
          0
        ),
        totalEstimatedCost: categoryReports.reduce(
          (sum, cat) => sum + cat.totalEstimatedCost,
          0
        ),
      },
      byCategory: categoryReports.sort(
        (a, b) => b.totalDeficit - a.totalDeficit
      ),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/analytics/performance-metrics - Get database performance metrics
router.get("/performance-metrics", async (req, res, next) => {
  try {
    const analyzer = new QueryAnalyzer();

    // Get connection pool status
    const poolStatus = await analyzer.monitorConnectionPool();

    // Get index usage (if available)
    let indexAnalysis = null;
    try {
      indexAnalysis = await analyzer.analyzeIndexUsage();
    } catch (error) {
      // Index analysis might fail in some environments
      console.warn("Index analysis failed:", error.message);
    }

    // Get table sizes (if available)
    let tableSizes = [];
    try {
      tableSizes = await sequelize.query(
        `
        SELECT
          tablename,
          pg_size_pretty(pg_total_relation_size(tablename::regclass)) as size,
          pg_total_relation_size(tablename::regclass) as size_bytes
        FROM pg_tables
        WHERE schemaname = 'public'
        ORDER BY pg_total_relation_size(tablename::regclass) DESC
      `,
        {
          type: sequelize.QueryTypes.SELECT,
        }
      );
    } catch (error) {
      // Table size analysis might fail in some environments
      console.warn("Table size analysis failed:", error.message);
    }

    res.json({
      connectionPool: poolStatus,
      tableSizes: tableSizes.map((table) => ({
        tableName: table.tablename,
        size: table.size,
        sizeBytes: parseInt(table.size_bytes),
      })),
      indexAnalysis: indexAnalysis
        ? {
            totalIndexes: indexAnalysis.indexStats.length,
            unusedIndexes: indexAnalysis.unusedIndexes.length,
            recommendations: indexAnalysis.recommendations,
          }
        : null,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/analytics/top-products - Get top products by various metrics
router.get("/top-products", async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 10, 50);
    const metric = req.query.metric || "value"; // value, quantity, transactions

    let orderClause;
    let selectClause = `
      p.id, p.sku, p.name, p.quantity, p.price, p.cost,
      c.name as category_name,
      (p.quantity * p.cost) as inventory_value,
      (p.quantity * p.price) as retail_value
    `;

    switch (metric) {
      case "quantity":
        orderClause = "p.quantity DESC";
        break;
      case "transactions":
        selectClause += `, COUNT(it.id) as transaction_count`;
        orderClause = "transaction_count DESC";
        break;
      case "value":
      default:
        orderClause = "inventory_value DESC";
        break;
    }

    const query = `
      SELECT ${selectClause}
      FROM "Products" p
      JOIN "Categories" c ON p.category_id = c.id
      ${metric === "transactions" ? 'LEFT JOIN "InventoryTransactions" it ON p.id = it.product_id' : ""}
      WHERE p.is_active = true
      ${metric === "transactions" ? "GROUP BY p.id, c.name" : ""}
      ORDER BY ${orderClause}
      LIMIT :limit
    `;

    const topProducts = await sequelize.query(query, {
      replacements: { limit },
      type: sequelize.QueryTypes.SELECT,
    });

    res.json({
      metric,
      limit,
      products: topProducts.map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        categoryName: product.category_name,
        quantity: parseInt(product.quantity),
        price: parseFloat(product.price),
        cost: parseFloat(product.cost),
        inventoryValue: parseFloat(product.inventory_value),
        retailValue: parseFloat(product.retail_value),
        transactionCount: product.transaction_count
          ? parseInt(product.transaction_count)
          : undefined,
      })),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/analytics/trends - Get inventory trends
router.get("/trends", async (req, res, next) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    // Get daily inventory changes
    const trends = await sequelize.query(
      `
      SELECT 
        DATE(created_at) as date,
        SUM(CASE WHEN transaction_type = 'IN' THEN quantity ELSE 0 END) as inbound,
        SUM(CASE WHEN transaction_type = 'OUT' THEN ABS(quantity) ELSE 0 END) as outbound,
        SUM(CASE WHEN transaction_type = 'ADJUSTMENT' THEN quantity ELSE 0 END) as adjustments,
        COUNT(*) as total_transactions
      FROM "InventoryTransactions"
      WHERE created_at >= :startDate
      GROUP BY DATE(created_at)
      ORDER BY date DESC
    `,
      {
        replacements: { startDate: startDate.toISOString() },
        type: sequelize.QueryTypes.SELECT,
      }
    );

    res.json({
      period: {
        startDate: startDate.toISOString(),
        endDate: new Date().toISOString(),
        days,
      },
      trends: trends.map((trend) => ({
        date: trend.date,
        inbound: parseInt(trend.inbound) || 0,
        outbound: parseInt(trend.outbound) || 0,
        adjustments: parseInt(trend.adjustments) || 0,
        netChange:
          (parseInt(trend.inbound) || 0) -
          (parseInt(trend.outbound) || 0) +
          (parseInt(trend.adjustments) || 0),
        totalTransactions: parseInt(trend.total_transactions),
      })),
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
