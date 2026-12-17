import dotenv from 'dotenv';
dotenv.config();

const BASE_REQUIRED_ENV = [
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
  'PINECONE_API_KEY',
  'PINECONE_INDEX_NAME',
];

function getMissingEnv() {
  const required = [...BASE_REQUIRED_ENV];
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    required.push('MONGODB_URI');
  }
  return required.filter((key) => !process.env[key]);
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
  clientOrigin: process.env.CLIENT_ORIGIN || process.env.CLIENT_URL || 'http://localhost:5173',
  nodeEnv: process.env.NODE_ENV || 'development',

  mongodb: {
    uri: process.env.MONGODB_URI,
    dbName: process.env.MONGODB_DB || 'docqa',
  },

  cloudflare: {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
    embeddingModel: process.env.CLOUDFLARE_EMBEDDING_MODEL || '@cf/baai/bge-base-en-v1.5',
    chatModel: process.env.CLOUDFLARE_CHAT_MODEL || '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
  },

  pinecone: {
    apiKey: process.env.PINECONE_API_KEY,
    indexName: process.env.PINECONE_INDEX_NAME,
    namespace: process.env.PINECONE_NAMESPACE || 'cf-bge-base-v15',
    environment: process.env.PINECONE_ENVIRONMENT,
  },

  rag: {
    similarityThreshold: parseFloat(process.env.SIMILARITY_THRESHOLD) || 0.35,
    topK: parseInt(process.env.TOP_K, 10) || 12,
    broadTopK: parseInt(process.env.BROAD_TOP_K, 10) || 30,
    maxContextChars: parseInt(process.env.MAX_CONTEXT_CHARS, 10) || 14000,
    chunkSize: parseInt(process.env.CHUNK_SIZE, 10) || 800,
    chunkOverlap: parseInt(process.env.CHUNK_OVERLAP, 10) || 150,
  },
};