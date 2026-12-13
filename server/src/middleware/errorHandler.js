/**
 * Centralized error handling middleware.
 * Maps multer and application errors to clean JSON responses without leaking stack traces or secrets.
 */
function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 413;
    message = 'File too large (max 4 MB)';
  } else if (err.name === 'MulterError') {
    statusCode = 400;
  }

  console.error(`[${new Date().toISOString()}] Error (${statusCode}): ${message}`);

  res.status(statusCode).json({
    success: false,
    error: {
      message,
    },
  });
}

export default errorHandler;
