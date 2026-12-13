import path from 'path';
import config from '../config/env.js';

const { chunkSize, chunkOverlap } = config.rag;

import pdfParse from 'pdf-parse/lib/pdf-parse.js';

/**
 * Extracts text from a file buffer based on its MIME type / extension.
 * Supports .pdf, .txt, and .md files.
 * @param {Buffer} buffer
 * @param {string} fileName
 * @returns {Promise<string>} extracted plain text
 */
async function extractText(buffer, fileName) {
  const ext = path.extname(fileName).toLowerCase();

  switch (ext) {
    case '.pdf': {
      const data = await pdfParse(buffer);
      return data.text || '';
    }
    case '.txt':
    case '.md': {
      return buffer.toString('utf8');
    }
    default: {
      throw new Error(`Unsupported file type: ${ext}`);
    }
  }
}

/**
 * Splits text into overlapping chunks along sentence/paragraph boundaries.
 * Each chunk is tagged with metadata.
 * @param {string} text
 * @param {string} docId
 * @param {string} fileName
 * @returns {Array<{docId: string, fileName: string, chunkIndex: number, text: string}>}
 */
function chunkText(text, docId, fileName) {
  if (!text || text.trim().length === 0) {
    return [];
  }

  const size = chunkSize;
    const overlap = chunkOverlap;
  const chunks = [];

  // Split into sentences first to respect boundaries
  const sentenceRegex = /(?<=[.!?])\s+/;
  const sentences = text.split(sentenceRegex).filter((s) => s.trim().length > 0);

  let currentChunk = '';
  let chunkIndex = 0;

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    // If adding this sentence would exceed chunk size and we already have content
    if (
      currentChunk.length > 0 &&
      currentChunk.length + trimmed.length + 1 > size
    ) {
      chunks.push({
        docId,
        fileName,
        chunkIndex,
        text: currentChunk.trim(),
      });
      chunkIndex++;

      // Start new chunk with overlap from the end of the previous chunk
      const overlapText = currentChunk.slice(-overlap);
      currentChunk = overlapText ? overlapText + ' ' + trimmed : trimmed;
    } else {
      currentChunk = currentChunk ? currentChunk + ' ' + trimmed : trimmed;
    }
  }

  // Push the final chunk
  if (currentChunk.trim().length > 0) {
    chunks.push({
      docId,
      fileName,
      chunkIndex,
      text: currentChunk.trim(),
    });
  }

  return chunks;
}

/**
 * Processes a file: extracts text and chunks it.
 * @param {Buffer} buffer
 * @param {string} fileName
 * @param {string} docId
 * @returns {Promise<Array<{docId, fileName, chunkIndex, text}>>}
 */
async function processFile(buffer, fileName, docId) {
  const text = await extractText(buffer, fileName);
  return chunkText(text, docId, fileName);
}

export {
  extractText,
  chunkText,
  processFile,
};