import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MongoClient } from 'mongodb';
import config from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DOCUMENTS_PATH = path.join(DATA_DIR, 'documents.json');
const COLLECTION_NAME = 'documents';

function isProductionOrVercel() {
  return Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';
}

function shouldUseMongo() {
  if (process.env.MONGODB_URI || config.mongodb?.uri) {
    return true;
  }
  if (isProductionOrVercel()) {
    const err = new Error('Missing required environment variable: MONGODB_URI');
    err.statusCode = 503;
    throw err;
  }
  return false;
}

/**
 * Returns the cached MongoDB `documents` collection and lazily creates a unique index on `docId`.
 * Caches client/connection promise on `globalThis` across serverless invocations.
 */
async function getDocumentsCollection() {
  const uri = process.env.MONGODB_URI || config.mongodb?.uri;
  if (!uri) {
    const err = new Error('Missing required environment variable: MONGODB_URI');
    err.statusCode = 503;
    throw err;
  }

  if (!globalThis.__mongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 10000,
    });
    globalThis.__mongoClientPromise = client.connect().catch((err) => {
      globalThis.__mongoClientPromise = null;
      throw err;
    });
  }

  const client = await globalThis.__mongoClientPromise;
  const dbName = process.env.MONGODB_DB || config.mongodb?.dbName || 'docqa';
  const collection = client.db(dbName).collection(COLLECTION_NAME);

  if (!globalThis.__mongoDocIdIndexPromise) {
    globalThis.__mongoDocIdIndexPromise = collection
      .createIndex({ docId: 1 }, { unique: true })
      .catch((err) => {
        globalThis.__mongoDocIdIndexPromise = null;
        throw err;
      });
  }
  await globalThis.__mongoDocIdIndexPromise;

  return collection;
}

function normalizeDoc(doc) {
  if (!doc) return undefined;
  const { _id, ...rest } = doc;
  const docId = rest.docId || rest.id;
  const uploadedAt = rest.uploadedAt || rest.uploadDate || new Date().toISOString();
  return {
    ...rest,
    id: docId,
    docId,
    uploadedAt,
    uploadDate: uploadedAt,
  };
}

// Local development JSON fallback (disabled when process.env.VERCEL or production is set)
function ensureLocalDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DOCUMENTS_PATH)) {
    fs.writeFileSync(DOCUMENTS_PATH, '[]', 'utf8');
  }
}

function loadLocalDocuments() {
  try {
    ensureLocalDataDir();
    const data = fs.readFileSync(DOCUMENTS_PATH, 'utf8');
    return JSON.parse(data).map(normalizeDoc);
  } catch (error) {
    console.error('Failed to load local documents registry:', error);
    return [];
  }
}

function saveLocalDocuments(documents) {
  ensureLocalDataDir();
  fs.writeFileSync(DOCUMENTS_PATH, JSON.stringify(documents, null, 2), 'utf8');
}

/**
 * Loads all document metadata ordered by most recently uploaded.
 * @returns {Promise<Array<{id: string, docId: string, fileName: string, size?: number, mimeType?: string, chunkCount: number, uploadedAt: string, uploadDate: string, status: string}>>}
 */
async function loadDocuments() {
  if (!shouldUseMongo()) {
    return loadLocalDocuments();
  }
  const collection = await getDocumentsCollection();
  const docs = await collection.find({}).sort({ uploadedAt: -1 }).toArray();
  return docs.map(normalizeDoc);
}

/**
 * Replaces all document entries (used primarily for test/sync utilities).
 * @param {Array} documents
 */
async function saveDocuments(documents) {
  if (!shouldUseMongo()) {
    saveLocalDocuments(documents);
    return;
  }
  const collection = await getDocumentsCollection();
  await collection.deleteMany({});
  if (documents && documents.length > 0) {
    await collection.insertMany(documents.map(normalizeDoc));
  }
}

/**
 * Adds a new document entry to the registry.
 * @param {Object} doc
 * @returns {Promise<Object>} the added document entry
 */
async function addDocument(doc) {
  const normalized = normalizeDoc(doc);
  if (!shouldUseMongo()) {
    const documents = loadLocalDocuments();
    documents.unshift(normalized);
    saveLocalDocuments(documents);
    return normalized;
  }
  const collection = await getDocumentsCollection();
  await collection.insertOne({ ...normalized });
  return normalized;
}

/**
 * Removes a document entry by docId.
 * @param {string} docId
 * @returns {Promise<boolean>} true if removed
 */
async function removeDocument(docId) {
  if (!shouldUseMongo()) {
    const documents = loadLocalDocuments();
    const filtered = documents.filter((d) => d.docId !== docId && d.id !== docId);
    if (filtered.length === documents.length) return false;
    saveLocalDocuments(filtered);
    return true;
  }
  const collection = await getDocumentsCollection();
  const result = await collection.deleteOne({ $or: [{ docId }, { id: docId }] });
  return result.deletedCount > 0;
}

/**
 * Finds a document entry by docId.
 * @param {string} docId
 * @returns {Promise<Object|undefined>}
 */
async function getDocument(docId) {
  if (!shouldUseMongo()) {
    const documents = loadLocalDocuments();
    return documents.find((d) => d.docId === docId || d.id === docId);
  }
  const collection = await getDocumentsCollection();
  const doc = await collection.findOne({ $or: [{ docId }, { id: docId }] });
  return normalizeDoc(doc);
}

/**
 * Updates a document entry by docId.
 * @param {string} docId
 * @param {Object} updates
 * @returns {Promise<Object|undefined>}
 */
async function updateDocument(docId, updates) {
  if (!shouldUseMongo()) {
    const documents = loadLocalDocuments();
    const idx = documents.findIndex((d) => d.docId === docId || d.id === docId);
    if (idx === -1) return undefined;
    documents[idx] = normalizeDoc({ ...documents[idx], ...updates });
    saveLocalDocuments(documents);
    return documents[idx];
  }
  const collection = await getDocumentsCollection();
  const result = await collection.findOneAndUpdate(
    { $or: [{ docId }, { id: docId }] },
    { $set: updates },
    { returnDocument: 'after' }
  );
  return normalizeDoc(result);
}

export {
  loadDocuments,
  saveDocuments,
  addDocument,
  removeDocument,
  getDocument,
  updateDocument,
  DOCUMENTS_PATH,
};
