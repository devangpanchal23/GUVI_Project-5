import express from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';

import { addDocument, getDocument, removeDocument, loadDocuments, saveDocuments } from '../services/registryService.js';
import { processFile } from '../services/parserService.js';
import { embedTexts } from '../services/embeddingService.js';
import { upsertVectors, deleteVectorsByDocId, listDocumentsFromPinecone } from '../services/vectorService.js';

const router = express.Router();

// Configure multer for in-memory uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    const ext = file.originalname.toLowerCase();
    if (ext.endsWith('.pdf') || ext.endsWith('.txt') || ext.endsWith('.md')) {
      cb(null, true);
    } else {
      const err = new Error('Only .pdf, .txt, and .md files are allowed');
      err.statusCode = 400;
      cb(err, false);
    }
  },
});

/**
 * POST /api/documents/upload
 * Uploads a document, extracts text, chunks it, generates embeddings, and upserts to Pinecone.
 */
router.post('/upload', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: { message: 'No file provided' } });
    }

    const { originalname: fileName } = req.file;
    const docId = uuidv4();

    // 1. Extract text and chunk
    const chunks = await processFile(req.file.buffer, fileName, docId);

    if (chunks.length === 0) {
      return res.status(400).json({
        success: false,
        error: { message: 'No extractable text found in document' },
      });
    }

    // 2. Generate embeddings for all chunk texts
    const texts = chunks.map((c) => c.text);
    const embeddings = await embedTexts(texts);

    // 3. Upsert vectors to Pinecone
    const uploadDate = new Date().toISOString();
    const vectors = chunks.map((chunk, i) => ({
      id: `${docId}-${chunk.chunkIndex}`,
      values: embeddings[i],
      metadata: {
        docId,
        fileName,
        chunkIndex: chunk.chunkIndex,
        uploadDate,
        text: chunk.text,
      },
    }));

    await upsertVectors(vectors);

    // 4. Persist document metadata
    const docEntry = {
      id: docId,
      fileName,
      uploadDate,
      chunkCount: chunks.length,
      status: 'indexed',
    };
    addDocument(docEntry);

    res.status(201).json({
      success: true,
      data: {
        docId,
        fileName,
        chunkCount: chunks.length,
        status: 'indexed',
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/documents
 * Lists all indexed documents.
 */
router.get('/', async (req, res, next) => {
  try {
    const localDocs = loadDocuments();
    if (process.env.VERCEL || localDocs.length === 0) {
      const pineconeDocs = await listDocumentsFromPinecone();
      const localById = new Map(localDocs.map((d) => [d.id, d]));
      const merged = pineconeDocs.map((pDoc) => ({
        ...pDoc,
        uploadDate: localById.get(pDoc.id)?.uploadDate || pDoc.uploadDate,
      }));
      if (merged.length > 0) {
        saveDocuments(merged);
      }
      return res.json({ success: true, data: merged });
    }
    res.json({ success: true, data: localDocs });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/documents/:docId
 * Deletes a document and its vectors from Pinecone.
 */
router.delete('/:docId', async (req, res, next) => {
  try {
    const { docId } = req.params;

    let doc = getDocument(docId);
    if (!doc && process.env.VERCEL) {
      const pineconeDocs = await listDocumentsFromPinecone();
      doc = pineconeDocs.find((d) => d.id === docId);
    }
    if (!doc) {
      return res.status(404).json({ success: false, error: { message: 'Document not found' } });
    }

    // Delete vectors from Pinecone (pass chunkCount for ID-based deletion)
    await deleteVectorsByDocId(docId, doc.chunkCount || 0);

    // Remove from registry
    removeDocument(docId);

    res.json({ success: true, data: { message: 'Document deleted successfully' } });
  } catch (error) {
    next(error);
  }
});

export default router;