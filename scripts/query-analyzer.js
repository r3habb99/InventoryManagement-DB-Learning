const { sequelize } = require("../src/config/database");
const { Product, Category, InventoryTransaction } = require("../src/models");
const { logger } = require("../src/config/database");

class QueryAnalyzer {
  constructor() {
    this.queryStats = new Map();
    this.slowQueries = [];
    this.slowQueryThreshold = 1000; // 1 second
  }

  /**
   * Enable query monitoring
   */
  enableMonitoring() {
    const originalQuery = sequelize.query.bind(sequelize);

    sequelize.query = async function (sql, options = {}) {
      const startTime = Date.now();
      const queryId = Math.random().toString(36).substr(2, 9);

      try {
        const result = await originalQuery(sql, options);
        const duration = Date.now() - startTime;

        // Log slow queries
        if (duration > this.slowQueryThreshold) {
          this.slowQueries.push({
            queryId,
            sql: sql.substring(0, 200) + (sql.length > 200 ? "..." : ""),
            duration,
            timestamp: new Date(),
          });
        }

        // Update query statistics
        const queryType = this.getQueryType(sql);
        const stats = this.queryStats.get(queryType) || {
          count: 0,
          totalTime: 0,
          avgTime: 0,
        };
        stats.count++;
        stats.totalTime += duration;
        stats.avgTime = stats.totalTime / stats.count;
        this.queryStats.set(queryType, stats);

        return result;
      } catch (error) {
        const duration = Date.now() - startTime;
        logger.error("Query failed", {
          queryId,
          sql: sql.substring(0, 200),
          duration,
          error: error.message,
        });
        throw error;
      }
    }.bind(this);

    logger.info("Query monitoring enabled");
  }

  /**
   * Get query type from SQL
   */
  getQueryType(sql) {
    const normalizedSql = sql.trim().toUpperCase();
    if (normalizedSql.startsWith("SELECT")) return "SELECT";
    if (normalizedSql.startsWith("INSERT")) return "INSERT";
    if (normalizedSql.startsWith("UPDATE")) return "UPDATE";
    if (normalizedSql.startsWith("DELETE")) return "DELETE";
    if (normalizedSql.startsWith("CREATE")) return "CREATE";
    if (normalizedSql.startsWith("ALTER")) return "ALTER";
    if (normalizedSql.startsWith("DROP")) return "DROP";
    return "OTHER";
  }

  /**
   * Analyze query performance using EXPLAIN
   */
  async explainQuery(sql, params = {}) {
    try {
      const explainSql = `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`;
      const [results] = await sequelize.query(explainSql, {
        replacements: params,
        type: sequelize.QueryTypes.SELECT,
      });

      const plan = results["QUERY PLAN"][0];

      return {
        sql: sql.substring(0, 200) + (sql.length > 200 ? "..." : ""),
        executionTime: plan["Execution Time"],
        planningTime: plan["Planning Time"],
        plan: plan.Plan,
        analysis: this.analyzePlan(plan.Plan),
      };
    } catch (error) {
      logger.error("Query explain failed", { sql, error: error.message });
      throw error;
    }
  }

  /**
   * Analyze execution plan for optimization opportunities
   */
  analyzePlan(plan) {
    const issues = [];
    const recommendations = [];

    // Check for sequential scans
    if (plan["Node Type"] === "Seq Scan") {
      issues.push("Sequential scan detected");
      recommendations.push("Consider adding an index on the filtered columns");
    }

    // Check for high cost operations
    if (plan["Total Cost"] > 1000) {
      issues.push("High cost operation detected");
      recommendations.push("Review query structure and consider optimization");
    }

    // Check for nested loops with high row counts
    if (plan["Node Type"] === "Nested Loop" && plan["Plan Rows"] > 1000) {
      issues.push("Expensive nested loop detected");
      recommendations.push("Consider using hash join or merge join instead");
    }

    // Recursively analyze child plans
    if (plan.Plans) {
      plan.Plans.forEach((childPlan) => {
        const childAnalysis = this.analyzePlan(childPlan);
        issues.push(...childAnalysis.issues);
        recommendations.push(...childAnalysis.recommendations);
      });
    }

    return { issues, recommendations };
  }

  /**
   * Analyze common inventory queries
   */
  async analyzeInventoryQueries() {
    const queries = [
      {
        name: "Find Low Stock Products",
        sql: `
          SELECT p.id, p.sku, p.name, p.quantity, p.min_stock_level, c.name as category_name
          FROM "Products" p
          JOIN "Categories" c ON p.category_id = c.id
          WHERE p.quantity <= p.min_stock_level AND p.is_active = true
          ORDER BY (p.quantity - p.min_stock_level) ASC
          LIMIT 50
        `,
      },
      {
        name: "Product Transaction History",
        sql: `
          SELECT it.*, p.sku, p.name
          FROM "InventoryTransactions" it
          JOIN "Products" p ON it.product_id = p.id
          WHERE it.product_id = $1
          ORDER BY it.created_at DESC
          LIMIT 100
        `,
        params: { 1: "sample-product-id" },
      },
      {
        name: "Inventory Valuation by Category",
        sql: `
          SELECT c.name as category_name,
                 COUNT(p.id) as product_count,
                 SUM(p.quantity * p.cost) as total_cost_value,
                 SUM(p.quantity * p.price) as total_retail_value
          FROM "Categories" c
          LEFT JOIN "Products" p ON c.id = p.category_id AND p.is_active = true
          WHERE c.is_active = true
          GROUP BY c.id, c.name
          ORDER BY total_cost_value DESC
        `,
      },
      {
        name: "Recent Transaction Summary",
        sql: `
          SELECT it.transaction_type,
                 COUNT(*) as transaction_count,
                 SUM(ABS(it.quantity)) as total_quantity,
                 AVG(ABS(it.quantity)) as avg_quantity
          FROM "InventoryTransactions" it
          WHERE it.created_at >= NOW() - INTERVAL '24 hours'
          GROUP BY it.transaction_type
          ORDER BY transaction_count DESC
        `,
      },
    ];

    const analysisResults = [];

    for (const query of queries) {
      try {
        logger.info(`Analyzing query: ${query.name}`);

        const analysis = await this.explainQuery(query.sql, query.params || {});
        analysisResults.push({
          name: query.name,
          ...analysis,
        });
      } catch (error) {
        logger.error(`Failed to analyze query: ${query.name}`, {
          error: error.message,
        });
        analysisResults.push({
          name: query.name,
          error: error.message,
        });
      }
    }

    return analysisResults;
  }

  /**
   * Check index usage and recommendations
   */
  async analyzeIndexUsage() {
    try {
      // Get index usage statistics
      const indexStats = await sequelize.query(
        `
        SELECT 
          schemaname,
          tablename,
          indexname,
          idx_scan,
          idx_tup_read,
          idx_tup_fetch
        FROM pg_stat_user_indexes
        WHERE schemaname = 'public'
        ORDER BY idx_scan DESC
      `,
        { type: sequelize.QueryTypes.SELECT }
      );

      // Get unused indexes
      const unusedIndexes = await sequelize.query(
        `
        SELECT 
          schemaname,
          tablename,
          indexname,
          pg_size_pretty(pg_relation_size(indexrelid)) as size
        FROM pg_stat_user_indexes
        WHERE schemaname = 'public' AND idx_scan = 0
        ORDER BY pg_relation_size(indexrelid) DESC
      `,
        { type: sequelize.QueryTypes.SELECT }
      );

      // Get table sizes
      const tableSizes = await sequelize.query(
        `
        SELECT 
          tablename,
          pg_size_pretty(pg_total_relation_size(tablename::regclass)) as size,
          pg_total_relation_size(tablename::regclass) as size_bytes
        FROM pg_tables
        WHERE schemaname = 'public'
        ORDER BY pg_total_relation_size(tablename::regclass) DESC
      `,
        { type: sequelize.QueryTypes.SELECT }
      );

      return {
        indexStats,
        unusedIndexes,
        tableSizes,
        recommendations: this.generateIndexRecommendations(
          indexStats,
          unusedIndexes
        ),
      };
    } catch (error) {
      logger.error("Index analysis failed", { error: error.message });
      throw error;
    }
  }

  /**
   * Generate index recommendations
   */
  generateIndexRecommendations(indexStats, unusedIndexes) {
    const recommendations = [];

    // Recommend removing unused indexes
    unusedIndexes.forEach((index) => {
      if (!index.indexname.endsWith("_pkey")) {
        // Don't recommend removing primary keys
        recommendations.push({
          type: "REMOVE_UNUSED_INDEX",
          message: `Consider removing unused index: ${index.indexname} on ${index.tablename} (Size: ${index.size})`,
          priority: "MEDIUM",
        });
      }
    });

    // Recommend optimizing low-usage indexes
    indexStats.forEach((index) => {
      if (index.idx_scan < 10 && !index.indexname.endsWith("_pkey")) {
        recommendations.push({
          type: "LOW_USAGE_INDEX",
          message: `Index ${index.indexname} on ${index.tablename} has low usage (${index.idx_scan} scans)`,
          priority: "LOW",
        });
      }
    });

    return recommendations;
  }

  /**
   * Monitor connection pool health
   */
  async monitorConnectionPool() {
    const pool = sequelize.connectionManager.pool;
    const config = sequelize.config.pool || {};

    return {
      size: pool.size || 0,
      available: pool.available || 0,
      using: pool.using || 0,
      waiting: pool.waiting || 0,
      maxConnections: config.max || 5,
      minConnections: config.min || 0,
      healthStatus: (pool.size || 0) > 0 ? "HEALTHY" : "UNHEALTHY",
    };
  }

  /**
   * Generate performance report
   */
  generateReport() {
    const report = {
      timestamp: new Date(),
      queryStats: Object.fromEntries(this.queryStats),
      slowQueries: this.slowQueries.slice(-10), // Last 10 slow queries
      summary: {
        totalQueries: Array.from(this.queryStats.values()).reduce(
          (sum, stat) => sum + stat.count,
          0
        ),
        slowQueryCount: this.slowQueries.length,
        averageQueryTime: this.calculateAverageQueryTime(),
      },
    };

    return report;
  }

  /**
   * Calculate average query time across all queries
   */
  calculateAverageQueryTime() {
    const stats = Array.from(this.queryStats.values());
    if (stats.length === 0) return 0;

    const totalTime = stats.reduce((sum, stat) => sum + stat.totalTime, 0);
    const totalCount = stats.reduce((sum, stat) => sum + stat.count, 0);

    return totalCount > 0 ? totalTime / totalCount : 0;
  }

  /**
   * Print analysis report
   */
  async printAnalysisReport() {
    console.log("\n" + "=".repeat(80));
    console.log("DATABASE PERFORMANCE ANALYSIS REPORT");
    console.log("=".repeat(80));

    // Query Analysis
    console.log("\n1. QUERY PERFORMANCE ANALYSIS:");
    const queryAnalysis = await this.analyzeInventoryQueries();
    queryAnalysis.forEach((analysis) => {
      console.log(`\n   ${analysis.name}:`);
      if (analysis.error) {
        console.log(`     Error: ${analysis.error}`);
      } else {
        console.log(`     Execution Time: ${analysis.executionTime}ms`);
        console.log(`     Planning Time: ${analysis.planningTime}ms`);
        if (analysis.analysis.issues.length > 0) {
          console.log(`     Issues: ${analysis.analysis.issues.join(", ")}`);
          console.log(
            `     Recommendations: ${analysis.analysis.recommendations.join(", ")}`
          );
        } else {
          console.log(`     Status: Optimized`);
        }
      }
    });

    // Index Analysis
    console.log("\n2. INDEX USAGE ANALYSIS:");
    try {
      const indexAnalysis = await this.analyzeIndexUsage();
      console.log(`   Total Indexes: ${indexAnalysis.indexStats.length}`);
      console.log(`   Unused Indexes: ${indexAnalysis.unusedIndexes.length}`);

      if (indexAnalysis.recommendations.length > 0) {
        console.log("\n   Recommendations:");
        indexAnalysis.recommendations.forEach((rec) => {
          console.log(`     - ${rec.message} (Priority: ${rec.priority})`);
        });
      }
    } catch (error) {
      console.log(`   Error analyzing indexes: ${error.message}`);
    }

    // Connection Pool
    console.log("\n3. CONNECTION POOL STATUS:");
    try {
      const poolStatus = await this.monitorConnectionPool();
      console.log(`   Status: ${poolStatus.healthStatus}`);
      console.log(
        `   Active Connections: ${poolStatus.using}/${poolStatus.maxConnections}`
      );
      console.log(`   Available Connections: ${poolStatus.available}`);
      console.log(`   Waiting Connections: ${poolStatus.waiting}`);
    } catch (error) {
      console.log(`   Error monitoring connection pool: ${error.message}`);
    }

    // Query Statistics
    console.log("\n4. QUERY STATISTICS:");
    const report = this.generateReport();
    console.log(`   Total Queries: ${report.summary.totalQueries}`);
    console.log(`   Slow Queries: ${report.summary.slowQueryCount}`);
    console.log(
      `   Average Query Time: ${report.summary.averageQueryTime.toFixed(2)}ms`
    );

    console.log("\n" + "=".repeat(80));
  }
}

// Run analysis if this file is executed directly
if (require.main === module) {
  const analyzer = new QueryAnalyzer();

  analyzer
    .printAnalysisReport()
    .then(() => {
      console.log("\nAnalysis completed successfully!");
      process.exit(0);
    })
    .catch((error) => {
      console.error("\nAnalysis failed:", error.message);
      process.exit(1);
    });
}

module.exports = QueryAnalyzer;
