import path from 'path';
import config from '../config/env.js';

const { chunkSize, chunkOverlap } = config.rag;

import pdfParse from 'pdf-parse/lib/pdf-parse.js';

function normalizeText(text) {
  return text.replace(/\r\n?/g, '\n').replace(/\f/g, '\n\n').trim();
}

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
      return normalizeText(data.text || '');
    }
    case '.txt':
    case '.md': {
      return normalizeText(buffer.toString('utf8'));
    }
    default: {
      throw new Error(`Unsupported file type: ${ext}`);
    }
  }
}

function getSectionHeading(line) {
  const markdownHeading = line.match(/^#{1,4}\s+(.+?)\s*#*$/);
  if (markdownHeading) {
    return { title: markdownHeading[1].trim(), text: markdownHeading[1].trim() };
  }

  const projectHeading = line.match(/^Project\s+\d+\b(?:(?:\s*[:\-–—]\s*).*)?$/i);
  if (projectHeading) {
    return { title: line, text: line };
  }

  const numberedHeading = line.match(/^\d+(?:\.\d+)*[.)]?\s+(.+?)\s*$/);
  if (numberedHeading) {
    return { title: numberedHeading[1].trim(), text: line };
  }

  if (
    line.length <= 80 &&
    !/[.!?]$/.test(line) &&
    !/^[-*_]{3,}$/.test(line) &&
    !/^(?:[-*+]|\d+[.)])\s/.test(line)
  ) {
    return { title: line, text: line };
  }

  return null;
}

function splitOversizedSentence(sentence, maxLength) {
  const pieces = [];
  let remaining = sentence;

  while (remaining.length > maxLength) {
    let splitAt = remaining.lastIndexOf(' ', maxLength);
    if (splitAt <= 0) splitAt = maxLength;
    pieces.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) pieces.push(remaining);
  return pieces;
}

function joinUnits(units) {
  return units.reduce(
    (text, unit, index) => text + (index === 0 ? '' : unit.separatorBefore || ' ') + unit.text,
    ''
  );
}

/**
 * Splits text into paragraph- and sentence-aware chunks with bounded overlap.
 * @param {string} text
 * @param {string} docId
 * @param {string} fileName
 * @returns {Array<{docId: string, fileName: string, chunkIndex: number, sectionTitle: string, text: string, embeddingInput: string}>}
 */
function chunkText(text, docId, fileName) {
  if (!text || text.trim().length === 0) {
    return [];
  }

  const size = Math.max(1, chunkSize);
  const overlap = Math.max(0, chunkOverlap);
  const chunks = [];
  const sentenceRegex = /(?<=[.!?])\s+/;
  const paragraphs = normalizeText(text).split(/\n[ \t]*\n+/);
  const units = [];
  let sectionTitle = 'General';

  paragraphs.forEach((paragraph, paragraphIndex) => {
    paragraph.split('\n').forEach((line, lineIndex) => {
      const trimmedLine = line.trim();
      if (!trimmedLine) return;

      const heading = getSectionHeading(trimmedLine);
      const lineText = heading?.text || trimmedLine;
      if (heading) sectionTitle = heading.title;

      const sentences = heading ? [lineText] : lineText.split(sentenceRegex);
      sentences.forEach((sentence, sentenceIndex) => {
        const cleanSentence = sentence.trim();
        if (!cleanSentence) return;
        const separatorBefore =
          sentenceIndex > 0
            ? ' '
            : lineIndex > 0
              ? '\n'
              : paragraphIndex > 0
                ? '\n\n'
                : '';
        units.push({
          text: cleanSentence,
          sectionTitle,
          separatorBefore,
          completeSentence: !heading,
        });
      });
    });
  });

  let chunkIndex = 0;
  let currentUnits = [];

  const pushChunk = (chunkUnits) => {
    const cleanText = joinUnits(chunkUnits).trim();
    if (!cleanText) return;
    const currentIndex = chunkIndex++;
    const title = chunkUnits[0].sectionTitle;
    chunks.push({
      docId,
      fileName,
      chunkIndex: currentIndex,
      sectionTitle: title,
      text: cleanText,
      embeddingInput: `Document: ${fileName} | Section: ${title}\n\n${cleanText}`,
    });
  };

  const getOverlapUnits = (previousUnits, nextUnit) => {
    const trailingSentences = [];
    for (let i = previousUnits.length - 1; i >= 0 && trailingSentences.length < 2; i--) {
      if (!previousUnits[i].completeSentence) break;
      trailingSentences.unshift(previousUnits[i]);
    }

    for (let count = trailingSentences.length; count > 0; count--) {
      const candidate = trailingSentences.slice(-count).map((unit, index) => ({
        ...unit,
        separatorBefore: index === 0 ? '' : unit.separatorBefore,
      }));
      if (
        joinUnits(candidate).length <= overlap &&
        joinUnits([...candidate, nextUnit]).length <= size
      ) {
        return candidate;
      }
    }
    return [];
  };

  for (const unit of units) {
    if (currentUnits.length > 0 && currentUnits[0].sectionTitle !== unit.sectionTitle) {
      pushChunk(currentUnits);
      currentUnits = [];
    }

    if (unit.text.length > size) {
      pushChunk(currentUnits);
      currentUnits = [];
      for (const piece of splitOversizedSentence(unit.text, size)) {
        pushChunk([{ ...unit, text: piece, separatorBefore: '', completeSentence: false }]);
      }
      continue;
    }

    if (currentUnits.length > 0 && joinUnits([...currentUnits, unit]).length > size) {
      const previousUnits = currentUnits;
      pushChunk(previousUnits);
      currentUnits = getOverlapUnits(previousUnits, unit);
      if (currentUnits.length > 0) {
        currentUnits.push(unit);
      } else {
        currentUnits = [{ ...unit, separatorBefore: '' }];
      }
    } else {
      currentUnits.push(unit);
    }
  }

  if (currentUnits.length > 0) {
    pushChunk(currentUnits);
  }

  return chunks;
}

/**
 * Processes a file: extracts text and chunks it.
 * @param {Buffer} buffer
 * @param {string} fileName
 * @param {string} docId
 * @returns {Promise<Array<{docId, fileName, chunkIndex, sectionTitle, text, embeddingInput}>>}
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