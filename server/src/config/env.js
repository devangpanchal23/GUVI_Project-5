import dotenv from 'dotenv';
dotenv.config();

const REQUIRED_ENV = ['GEMINI_API_KEY', 'PINECONE_API_KEY', 'PINECONE_INDEX_NAME'];

function getMissingEnv() {
  return REQUIRED_ENV.filter((key) => !process.env[key]);
}

function assertRequiredEnv() {
  const missing = getMissingEnv();
  if (missing.length > 0) {
    const err = new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
    err.statusCode = 503;
    throw err;
  }
}

export { getMissingEnv, assertRequiredEnv };

export default {
  port: parseInt(process.env.PORT, 10) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  nodeEnv: process.env.NODE_ENV || 'development',

  gemini: {
    apiKey: process.env.GEMINI_API_KEY,
    embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
    chatModel: process.env.GEMINI_CHAT_MODEL || 'gemini-3.5-flash-lite',
    embeddingDimension: parseInt(process.env.EMBEDDING_DIMENSION, 10) || 768,
  },

  pinecone: {
    apiKey: process.env.PINECONE_API_KEY,
    indexName: process.env.PINECONE_INDEX_NAME,
    namespace: process.env.PINECONE_NAMESPACE || 'default',
    environment: process.env.PINECONE_ENVIRONMENT,
  },

  rag: {
    similarityThreshold: parseFloat(process.env.SIMILARITY_THRESHOLD) || 0.35,
    topK: parseInt(process.env.TOP_K, 10) || 5,
    chunkSize: parseInt(process.env.CHUNK_SIZE, 10) || 800,
    chunkOverlap: parseInt(process.env.CHUNK_OVERLAP, 10) || 150,
  },
};