import express from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';

import { addDocument, getDocument, removeDocument, loadDocuments } from '../services/registryService.js';
import { processFile } from '../services/parserService.js';
import { embedTexts } from '../services/embeddingService.js';
import { upsertVectors, deleteVectorsByDocId } from '../services/vectorService.js';

const router = express.Router();

const MAX_FILE_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB (under Vercel's 4.5 MB body limit)

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// Configure multer for in-memory uploads (no disk writes)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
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
router.post(
  '/upload',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ success: false, error: { message: 'No file provided' } });
    }

    const { originalname: fileName, size, mimetype: mimeType } = req.file;
    const docId = uuidv4();

    // 1. Extract text and chunk from memory buffer
    const chunks = await processFile(req.file.buffer, fileName, docId);

    if (chunks.length === 0) {
      return res.status(400).json({
        success: false,
        error: { message: 'No extractable text found in document' },
      });
    }

    // 2. Generate embeddings for all chunk texts
    const texts = chunks.map((c) => c.embeddingInput || c.text);
    const embeddings = await embedTexts(texts);

    // 3. Upsert vectors to Pinecone
    const uploadedAt = new Date().toISOString();
    const vectors = chunks.map((chunk, i) => ({
      id: `${docId}-${chunk.chunkIndex}`,
      values: embeddings[i],
      metadata: {
        docId,
        fileName,
        chunkIndex: chunk.chunkIndex,
        sectionTitle: chunk.sectionTitle,
        uploadedAt,
        text: chunk.text,
      },
    }));

    await upsertVectors(vectors);

    // 4. Persist document metadata in MongoDB (or local fallback in dev)
    const docEntry = {
      id: docId,
      docId,
      fileName,
      size,
      mimeType,
      chunkCount: chunks.length,
      uploadedAt,
      uploadDate: uploadedAt,
      status: 'indexed',
    };
    try {
      await addDocument(docEntry);
    } catch (error) {
      try {
        await deleteVectorsByDocId(docId, chunks.length);
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          `Document registry write failed and Pinecone vector cleanup also failed: ${cleanupError.message}`,
          { cause: error }
        );
      }
      throw error;
    }

    res.status(201).json({
      success: true,
      data: {
        docId,
        fileName,
        size,
        mimeType,
        chunkCount: chunks.length,
        uploadedAt,
        status: 'indexed',
      },
    });
  })
);

/**
 * GET /api/documents
 * Lists all indexed documents.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const documents = await loadDocuments();
    res.json({ success: true, data: documents });
  })
);

/**
 * DELETE /api/documents/:docId
 * Deletes a document's vectors from Pinecone first, then removes its registry record.
 */
router.delete(
  '/:docId',
  asyncHandler(async (req, res) => {
    const { docId } = req.params;

    const doc = await getDocument(docId);
    if (!doc) {
      return res.status(404).json({ success: false, error: { message: 'Document not found' } });
    }

    // Delete vectors from Pinecone first; if this fails, the registry record remains intact
    try {
      await deleteVectorsByDocId(docId, doc.chunkCount || 0);
    } catch (error) {
      const err = new Error(`Failed to delete document vectors from Pinecone: ${error.message}`);
      err.statusCode = error.statusCode || 502;
      throw err;
    }

    await removeDocument(docId);

    res.json({ success: true, data: { message: 'Document deleted successfully' } });
  })
);

export default router;
