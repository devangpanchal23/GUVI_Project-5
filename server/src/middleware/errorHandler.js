/**
 * Centralized error handling middleware.
 * Catches all thrown errors and returns a consistent JSON error response.
 */
function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || (err.name === 'MulterError' ? 400 : 500);
  const message = err.message || 'Internal Server Error';

  console.error(`[${new Date().toISOString()}] Error:`, err);

  res.status(statusCode).json({
    success: false,
    error: {
      message,
      statusCode,
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    },
  });
}

export default errorHandler;