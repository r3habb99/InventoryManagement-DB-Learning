const { logger } = require('../config/database');

/**
 * Global error handler middleware
 */
const errorHandler = (error, req, res, next) => {
  // Log the error
  logger.error('API Error', {
    error: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    requestId: req.id
  });

  // Default error response
  let statusCode = 500;
  let errorResponse = {
    error: 'Internal Server Error',
    message: 'An unexpected error occurred',
    timestamp: new Date().toISOString(),
    requestId: req.id
  };

  // Handle specific error types
  if (error.name === 'ValidationError') {
    statusCode = 400;
    errorResponse = {
      error: 'Validation Error',
      message: error.message,
      details: error.errors || [],
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.name === 'SequelizeValidationError') {
    statusCode = 400;
    errorResponse = {
      error: 'Database Validation Error',
      message: 'One or more fields failed validation',
      details: error.errors.map(err => ({
        field: err.path,
        message: err.message,
        value: err.value
      })),
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.name === 'SequelizeUniqueConstraintError') {
    statusCode = 409;
    errorResponse = {
      error: 'Duplicate Entry',
      message: 'A record with this value already exists',
      details: error.errors.map(err => ({
        field: err.path,
        message: err.message,
        value: err.value
      })),
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.name === 'SequelizeForeignKeyConstraintError') {
    statusCode = 400;
    errorResponse = {
      error: 'Foreign Key Constraint',
      message: 'Referenced record does not exist',
      details: {
        table: error.table,
        field: error.fields
      },
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.name === 'SequelizeConnectionError') {
    statusCode = 503;
    errorResponse = {
      error: 'Database Connection Error',
      message: 'Unable to connect to database',
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.name === 'SequelizeTimeoutError') {
    statusCode = 408;
    errorResponse = {
      error: 'Database Timeout',
      message: 'Database operation timed out',
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.message.includes('Optimistic lock failed')) {
    statusCode = 409;
    errorResponse = {
      error: 'Concurrent Modification',
      message: 'The record was modified by another process. Please refresh and try again.',
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.message.includes('Insufficient inventory')) {
    statusCode = 400;
    errorResponse = {
      error: 'Insufficient Inventory',
      message: error.message,
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.message.includes('Product not found')) {
    statusCode = 404;
    errorResponse = {
      error: 'Product Not Found',
      message: error.message,
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.message.includes('Category not found')) {
    statusCode = 404;
    errorResponse = {
      error: 'Category Not Found',
      message: error.message,
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  } else if (error.statusCode) {
    // Custom error with status code
    statusCode = error.statusCode;
    errorResponse = {
      error: error.name || 'Application Error',
      message: error.message,
      timestamp: new Date().toISOString(),
      requestId: req.id
    };
  }

  // Don't expose internal errors in production
  if (process.env.NODE_ENV === 'production' && statusCode === 500) {
    errorResponse.message = 'An unexpected error occurred';
    delete errorResponse.details;
  }

  // Add development-only details
  if (process.env.NODE_ENV === 'development') {
    errorResponse.stack = error.stack;
    errorResponse.originalError = error.name;
  }

  res.status(statusCode).json(errorResponse);
};

module.exports = errorHandler;
