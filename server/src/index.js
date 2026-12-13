import express from 'express';
import cors from 'cors';

import env, { getMissingEnv } from './config/env.js';
import errorHandler from './middleware/errorHandler.js';
import documentRoutes from './routes/documentRoutes.js';
import chatRoutes from './routes/chatRoutes.js';

const app = express();

// Build CORS allowlist (supports comma-separated CLIENT_URL or * and *.vercel.app on Vercel)
const configuredOrigins = (env.clientUrl || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/$/, '');
      if (
        configuredOrigins.includes('*') ||
        configuredOrigins.includes(normalized) ||
        normalized === 'http://localhost:5173' ||
        (process.env.VERCEL && !process.env.CLIENT_URL && normalized.endsWith('.vercel.app'))
      ) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
  })
);
app.use(express.json({ limit: '10mb' }));

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    success: true,
    service: 'Project 05 RAG Server',
    status: 'ok',
    health: '/api/health',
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