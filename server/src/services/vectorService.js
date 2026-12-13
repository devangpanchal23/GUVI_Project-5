import { Pinecone } from '@pinecone-database/pinecone';

import config from '../config/env.js';

const { pinecone, gemini } = config;

let pineconeClient = null;
let index = null;

/**
 * Waits until the Pinecone index is ready (not initializing).
 * @param {string} indexName
 * @param {number} maxRetries
 * @param {number} delayMs
 */
async function waitForIndexReady(indexName, maxRetries = 30, delayMs = 2000) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const desc = await pineconeClient.describeIndex(indexName);
      if (desc.status?.ready) {
        return;
      }
    } catch (error) {
      // Index may not exist yet; keep polling
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new Error(`Pinecone index "${indexName}" did not become ready in time`);
}

/**
 * Initializes the Pinecone client and connects to the target index namespace.
 * Creates the index if it does not exist and waits until it is ready.
 */
async function initPinecone() {
  if (index) return index;

  const client = new Pinecone({ apiKey: pinecone.apiKey });
  pineconeClient = client;

  // Check if index exists, create if not
  const existingIndexes = await client.listIndexes();
  const indexExists = (existingIndexes.indexes || []).some(
    (idx) => idx.name === pinecone.indexName
  );

  if (!indexExists) {
    await client.createIndex({
      name: pinecone.indexName,
      dimension: gemini.embeddingDimension,
      metric: 'cosine',
      spec: {
        serverless: {
          cloud: 'aws',
          region: 'us-east-1',
        },
      },
    });

    // Wait until the newly created index is ready before upserting
    await waitForIndexReady(pinecone.indexName);
  }

  index = client
    .index(pinecone.indexName)
    .namespace(pinecone.namespace || 'default');
  return index;
}

/**
 * Upserts vector records into Pinecone with metadata in batches.
 * @param {Array<{id: string, values: number[], metadata: Object}>} vectors
 * @returns {Promise<void>}
 */
async function upsertVectors(vectors) {
  if (!vectors || vectors.length === 0) return;
  const nsIndex = await initPinecone();
  const batchSize = 100;
  for (let i = 0; i < vectors.length; i += batchSize) {
    await nsIndex.upsert(vectors.slice(i, i + batchSize));
  }
}

/**
 * Queries Pinecone for the top K semantic matches.
 * @param {number[]} queryEmbedding
 * @param {number} topK
 * @param {string[]} [docIds] optional filter by document IDs
 * @param {number} [threshold] minimum similarity score
 * @returns {Promise<Array<{id: string, score: number, metadata: Object}>}
 */
async function queryVectors(queryEmbedding, topK, docIds = [], threshold = 0.35) {
  const nsIndex = await initPinecone();

  const queryOptions = {
    vector: queryEmbedding,
    topK,
    includeMetadata: true,
  };

  if (docIds && docIds.length > 0) {
    queryOptions.filter = { docId: { $in: docIds } };
  }

  const response = await nsIndex.query(queryOptions);

  const matches = (response.matches || []).filter(
    (m) => m.score !== undefined && m.score >= threshold
  );

  return matches.map((m) => ({
    id: m.id,
    score: m.score,
    metadata: m.metadata || {},
  }));
}

/**
 * Deletes all vectors associated with a document ID.
 * Pinecone serverless indexes reject metadata-filter deletes, so we delete by
 * explicit vector IDs (${docId}-0, ${docId}-1, ...) derived from chunkCount.
 * @param {string} docId
 * @param {number} chunkCount
 * @returns {Promise<void>}
 */
async function deleteVectorsByDocId(docId, chunkCount = 0) {
  const nsIndex = await initPinecone();

  if (chunkCount > 0) {
    // Delete by explicit vector IDs (preferred for serverless indexes)
    const ids = [];
    for (let i = 0; i < chunkCount; i++) {
      ids.push(`${docId}-${i}`);
    }
    await nsIndex.deleteMany(ids);
    return;
  }

  // Fallback: metadata-filter delete (may not work on serverless indexes)
  await nsIndex.deleteMany({ docId });
}

export {
  initPinecone,
  upsertVectors,
  queryVectors,
  deleteVectorsByDocId,
};