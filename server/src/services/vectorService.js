import { Pinecone } from '@pinecone-database/pinecone';

import config, { assertRequiredEnv } from '../config/env.js';

const { pinecone } = config;

if (!globalThis.__pineconeCache) {
  globalThis.__pineconeCache = { client: null, index: null, initPromise: null };
}

/**
 * Waits until the Pinecone index is ready (not initializing).
 * @param {Pinecone} client
 * @param {string} indexName
 * @param {number} maxRetries
 * @param {number} delayMs
 */
async function waitForIndexReady(client, indexName, maxRetries = 30, delayMs = 2000) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const desc = await client.describeIndex(indexName);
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
 * Caches client/index on globalThis across serverless invocations.
 */
async function initPinecone() {
  assertRequiredEnv();
  const cache = globalThis.__pineconeCache;
  if (cache.index) return cache.index;

  if (!cache.initPromise) {
    cache.initPromise = (async () => {
      const client = new Pinecone({ apiKey: pinecone.apiKey });

      const existingIndexes = await client.listIndexes();
      const indexExists = (existingIndexes.indexes || []).some(
        (idx) => idx.name === pinecone.indexName
      );

      if (!indexExists) {
        await client.createIndex({
          name: pinecone.indexName,
          dimension: 768,
          metric: 'cosine',
          spec: {
            serverless: {
              cloud: 'aws',
              region: 'us-east-1',
            },
          },
        });

        await waitForIndexReady(client, pinecone.indexName);
      }

      const nsIndex = client
        .index(pinecone.indexName)
        .namespace(pinecone.namespace);
      cache.client = client;
      cache.index = nsIndex;
      return nsIndex;
    })().catch((err) => {
      cache.initPromise = null;
      throw err;
    });
  }

  return cache.initPromise;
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
 * @param {number|{topK: number, docIds?: string[], threshold?: number}} topKOrOptions
 * @param {string[]} [docIds] optional filter by document IDs
 * @param {number} [threshold] minimum similarity score
 * @returns {Promise<Array<{id: string, score: number, metadata: Object}>}
 */
async function queryVectors(queryEmbedding, topKOrOptions, docIds = [], threshold = 0.35) {
  const nsIndex = await initPinecone();
  const options =
    typeof topKOrOptions === 'object' && topKOrOptions !== null
      ? topKOrOptions
      : { topK: topKOrOptions, docIds, threshold };

  const queryOptions = {
    vector: queryEmbedding,
    topK: options.topK,
    includeMetadata: true,
  };

  if (options.docIds && options.docIds.length > 0) {
    queryOptions.filter = { docId: { $in: options.docIds } };
  }

  const response = await nsIndex.query(queryOptions);

  const matches = (response.matches || []).filter(
    (match) =>
      options.threshold == null ||
      (match.score !== undefined && match.score >= options.threshold)
  );

  return matches.map((m) => ({
    id: m.id,
    score: m.score,
    metadata: m.metadata || {},
  }));
}

/**
 * Fetches every vector in the configured namespace for the requested documents.
 * With no IDs, it enumerates all vectors in the namespace.
 * @param {string[]} [docIds]
 * @returns {Promise<Array<{id: string, score: number, metadata: Object}>>}
 */
async function fetchDocChunks(docIds = []) {
  const nsIndex = await initPinecone();
  const prefixes = docIds.length > 0 ? docIds.map((docId) => `${docId}-`) : [null];
  const vectorIds = new Set();

  for (const prefix of prefixes) {
    let paginationToken;
    do {
      const page = await nsIndex.listPaginated({
        limit: 100,
        ...(prefix && { prefix }),
        ...(paginationToken && { paginationToken }),
      });
      for (const vector of page.vectors || []) {
        vectorIds.add(vector.id);
      }
      paginationToken = page.pagination?.next;
    } while (paginationToken);
  }

  const ids = Array.from(vectorIds);
  const requestedDocIds = new Set(docIds);
  const records = {};
  const batchSize = 100;
  for (let i = 0; i < ids.length; i += batchSize) {
    const response = await nsIndex.fetch(ids.slice(i, i + batchSize));
    Object.assign(records, response.records || {});
  }

  return ids
    .map((id) => ({
      id,
      score: 1,
      metadata: records[id]?.metadata || {},
    }))
    .filter(
      ({ metadata }) =>
        requestedDocIds.size === 0 || requestedDocIds.has(metadata.docId)
    )
    .sort((left, right) => {
      const fileOrder = String(left.metadata.fileName || '').localeCompare(
        String(right.metadata.fileName || '')
      );
      if (fileOrder !== 0) return fileOrder;
      return (
        Number(left.metadata.chunkIndex ?? Number.MAX_SAFE_INTEGER) -
        Number(right.metadata.chunkIndex ?? Number.MAX_SAFE_INTEGER)
      );
    });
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

  let ids = [];
  if (chunkCount > 0) {
    for (let i = 0; i < chunkCount; i++) {
      ids.push(`${docId}-${i}`);
    }
  } else {
    // Discover vector IDs by prefix for serverless indexes
    let paginationToken;
    do {
      const page = await nsIndex.listPaginated({
        prefix: `${docId}-`,
        limit: 100,
        ...(paginationToken && { paginationToken }),
      });
      for (const v of page.vectors || []) {
        ids.push(v.id);
      }
      paginationToken = page.pagination?.next;
    } while (paginationToken);
  }

  const batchSize = 1000;
  for (let i = 0; i < ids.length; i += batchSize) {
    await nsIndex.deleteMany(ids.slice(i, i + batchSize));
  }
}

/**
 * Reconstructs indexed document metadata directly from Pinecone vector IDs and metadata.
 * Ensures GET /api/documents works across serverless cold starts without relying on local disk.
 * @returns {Promise<Array<{id: string, fileName: string, uploadDate: string, chunkCount: number, status: string}>>}
 */
async function listDocumentsFromPinecone() {
  assertRequiredEnv();
  const client = new Pinecone({ apiKey: pinecone.apiKey });
  const existingIndexes = await client.listIndexes();
  const indexExists = (existingIndexes.indexes || []).some(
    (idx) => idx.name === pinecone.indexName
  );
  if (!indexExists) {
    return [];
  }

  const nsIndex = await initPinecone();

  const docGroups = new Map();
  let paginationToken;

  do {
    const page = await nsIndex.listPaginated({
      limit: 100,
      ...(paginationToken && { paginationToken }),
    });

    for (const v of page.vectors || []) {
      const match = v.id.match(/^(.+)-(\d+)$/);
      const docId = match ? match[1] : v.id;
      const chunkIdx = match ? parseInt(match[2], 10) : 0;

      if (!docGroups.has(docId)) {
        docGroups.set(docId, { count: 0, sampleId: v.id, minIdx: chunkIdx });
      }
      const entry = docGroups.get(docId);
      entry.count += 1;
      if (chunkIdx < entry.minIdx) {
        entry.minIdx = chunkIdx;
        entry.sampleId = v.id;
      }
    }

    paginationToken = page.pagination?.next;
  } while (paginationToken);

  if (docGroups.size === 0) {
    return [];
  }

  const sampleIds = Array.from(docGroups.values()).map((g) => g.sampleId);
  const records = {};
  const batchSize = 100;
  for (let i = 0; i < sampleIds.length; i += batchSize) {
    const fetched = await nsIndex.fetch(sampleIds.slice(i, i + batchSize));
    Object.assign(records, fetched.records || {});
  }

  const docs = [];
  for (const [docId, group] of docGroups.entries()) {
    const meta = records[group.sampleId]?.metadata || {};
    docs.push({
      id: meta.docId || docId,
      fileName: meta.fileName || 'Unknown Document',
      uploadDate: meta.uploadDate || new Date().toISOString(),
      chunkCount: group.count,
      status: 'indexed',
    });
  }

  return docs;
}

export {
  initPinecone,
  upsertVectors,
  queryVectors,
  fetchDocChunks,
  deleteVectorsByDocId,
  listDocumentsFromPinecone,
};