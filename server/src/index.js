import express from 'express';
import cors from 'cors';

import env, { getMissingEnv } from './config/env.js';
import errorHandler from './middleware/errorHandler.js';
import documentRoutes from './routes/documentRoutes.js';
import chatRoutes from './routes/chatRoutes.js';

const app = express();

// Build CORS allowlist from CLIENT_ORIGIN (comma-separated supported), plus localhost in development
const configuredOrigins = (env.clientOrigin || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

const isDev = env.nodeEnv !== 'production';

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/$/, '');
    if (
      configuredOrigins.includes('*') ||
      configuredOrigins.includes(normalized) ||
      (isDev && normalized === 'http://localhost:5173')
    ) {
      return callback(null, true);
    }
    const err = new Error(`CORS blocked for origin: ${origin}`);
    err.statusCode = 403;
    return callback(err);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204,
};

const corsMiddleware = cors(corsOptions);

// Apply CORS (and explicit OPTIONS preflight) before all routes and error handlers
app.use(corsMiddleware);
app.options('*', corsMiddleware);

app.use(express.json({ limit: '4mb' }));

// Root & /api base endpoints
app.get(['/', '/api'], (req, res) => {
  res.json({
    success: true,
    service: 'Project 05 RAG Server',
    status: 'ok',
    endpoints: ['/api/health', '/api/documents', '/api/chat'],
  });
});

// Routes
app.use('/api/documents', documentRoutes);
app.use('/api/chat', chatRoutes);

// Health check
app.get('/api/health', (req, res) => {
  const missingEnv = getMissingEnv();
  res.json({
    success: true,
    status: 'ok',
    configured: missingEnv.length === 0,
    ...(missingEnv.length > 0 && { missingEnv }),
    timestamp: new Date().toISOString(),
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, error: { message: 'Route not found' } });
});

// Error handler (must be last)
app.use(errorHandler);

if (!process.env.VERCEL) {
  app.listen(env.port, () => {
    console.log(`Server running on port ${env.port} in ${env.nodeEnv} mode`);
  });
}

export default app;
