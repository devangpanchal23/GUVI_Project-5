import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = process.env.VERCEL
  ? '/tmp/project05-data'
  : path.join(__dirname, '..', '..', 'data');
const DOCUMENTS_PATH = path.join(DATA_DIR, 'documents.json');

// Ensure the data directory and documents.json exist on first load
function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DOCUMENTS_PATH)) {
    fs.writeFileSync(DOCUMENTS_PATH, '[]', 'utf8');
  }
}

/**
 * Loads all document metadata from documents.json
 * @returns {Array<{id: string, fileName: string, uploadDate: string, chunkCount: number, status: string}>}
 */
function loadDocuments() {
  try {
    ensureDataDir();
    if (!fs.existsSync(DOCUMENTS_PATH)) {
      return [];
    }
    const data = fs.readFileSync(DOCUMENTS_PATH, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Failed to load documents registry:', error);
    return [];
  }
}

/**
 * Saves the full documents array to documents.json
 * @param {Array} documents
 */
function saveDocuments(documents) {
  try {
    ensureDataDir();
    fs.writeFileSync(DOCUMENTS_PATH, JSON.stringify(documents, null, 2), 'utf8');
  } catch (error) {
    console.error('Failed to save documents registry:', error);
    // Avoid failing requests on read-only serverless filesystems when Pinecone holds the source of truth
    if (!process.env.VERCEL) {
      throw new Error('Failed to persist document metadata');
    }
  }
}

/**
 * Adds a new document entry to the registry
 * @param {Object} doc
 * @returns {Object} the added document entry
 */
function addDocument(doc) {
  const documents = loadDocuments();
  documents.push(doc);
  saveDocuments(documents);
  return doc;
}

/**
 * Removes a document entry by id
 * @param {string} docId
 * @returns {boolean} true if removed
 */
function removeDocument(docId) {
  const documents = loadDocuments();
  const filtered = documents.filter((d) => d.id !== docId);
  if (filtered.length === documents.length) return false;
  saveDocuments(filtered);
  return true;
}

/**
 * Finds a document entry by id
 * @param {string} docId
 * @returns {Object|undefined}
 */
function getDocument(docId) {
  const documents = loadDocuments();
  return documents.find((d) => d.id === docId);
}

/**
 * Updates a document entry by id
 * @param {string} docId
 * @param {Object} updates
 * @returns {Object|undefined}
 */
function updateDocument(docId, updates) {
  const documents = loadDocuments();
  const index = documents.findIndex((d) => d.id === docId);
  if (index === -1) return undefined;
  documents[index] = { ...documents[index], ...updates };
  saveDocuments(documents);
  return documents[index];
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