import config from '../config/env.js';

const { cloudflare, rag } = config;
import { embedQuery } from './embeddingService.js';
import { queryVectors } from './vectorService.js';

function getCloudflareCredentials() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const missing = [];
  if (!accountId) missing.push('CLOUDFLARE_ACCOUNT_ID');
  if (!apiToken) missing.push('CLOUDFLARE_API_TOKEN');
  if (missing.length > 0) {
    throw new Error(`Missing required Cloudflare environment variable(s): ${missing.join(', ')}`);
  }
  return { accountId, apiToken };
}

const SYSTEM_INSTRUCTION = `You are a helpful AI assistant that answers questions based ONLY on the provided document sources.

RULES:
1. Answer using ONLY the information from the provided sources.
2. If the answer cannot be found in the sources, say "I couldn't find information about that in the uploaded documents."
3. Do NOT hallucinate or make up facts.
4. Cite your sources using [Source N] format where N corresponds to the source index.
5. Be concise and accurate.
6. If multiple sources support a point, cite all relevant sources.

FORMAT:
- Provide a direct answer
- Include inline citations like [Source 1], [Source 2], etc.
- Do not reference sources that were not provided
`;

function deduplicateMatches(matches) {
  const seenChunkKeys = new Set();
  const seenTexts = new Set();

  return matches.filter((match) => {
    const metadata = match.metadata || {};
    const hasChunkKey = metadata.docId != null && metadata.chunkIndex != null;
    const chunkKey = hasChunkKey ? `${metadata.docId}:${metadata.chunkIndex}` : null;
    const text = typeof metadata.text === 'string' ? metadata.text.trim() : '';

    if (chunkKey && seenChunkKeys.has(chunkKey)) return false;
    if (text && seenTexts.has(text)) return false;

    if (chunkKey) seenChunkKeys.add(chunkKey);
    if (text) seenTexts.add(text);
    return true;
  });
}

function sortMatchesByDocumentOrder(matches) {
  return [...matches].sort((left, right) => {
    const leftMetadata = left.metadata || {};
    const rightMetadata = right.metadata || {};
    const fileOrder = String(leftMetadata.fileName || '').localeCompare(
      String(rightMetadata.fileName || '')
    );
    if (fileOrder !== 0) return fileOrder;

    const leftIndex = Number(leftMetadata.chunkIndex ?? Number.MAX_SAFE_INTEGER);
    const rightIndex = Number(rightMetadata.chunkIndex ?? Number.MAX_SAFE_INTEGER);
    return leftIndex - rightIndex;
  });
}

function removeInvalidCitations(answer, sourceCount) {
  return answer
    .replace(/\[Source\s+(\d+)\]/gi, (tag, number) => {
      const sourceNumber = Number(number);
      return sourceNumber >= 1 && sourceNumber <= sourceCount ? tag : '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Processes a user question: retrieves relevant chunks, generates a grounded answer.
 * @param {string} question
 * @param {string[]} [docIds] optional filter by document IDs
 * @returns {Promise<{answer: string, sources: Array<{id: number, text: string, fileName: string, score: number}>}>}
 */
async function generateAnswer(question, docIds = []) {
  // 1. Embed the question
  const queryEmbedding = await embedQuery(question);

  // 2. Query Pinecone for top K matches
  const matches = await queryVectors(
    queryEmbedding,
    rag.topK,
    docIds,
    rag.similarityThreshold
  );

  if (matches.length === 0) {
    return {
      answer: "I couldn't find information about that in the uploaded documents.",
      sources: [],
    };
  }

  // 3. Deduplicate and restore document reading order before numbering sources.
  const orderedMatches = sortMatchesByDocumentOrder(deduplicateMatches(matches));
  const sources = orderedMatches.map((m, idx) => ({
    id: idx + 1,
    text: m.metadata.text || '',
    fileName: m.metadata.fileName || 'Unknown',
    score: m.score,
    chunkIndex: m.metadata.chunkIndex || 0,
    sectionTitle: m.metadata.sectionTitle || 'General',
  }));

  const context = sources
    .map((s) => `[Source ${s.id}] ${s.text}`)
    .join('\n\n');

  // 4. Generate answer via Cloudflare Workers AI with the existing grounding instructions
  const { accountId, apiToken } = getCloudflareCredentials();
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
  const body = JSON.stringify({
    model: cloudflare.chatModel,
    messages: [
      { role: 'system', content: SYSTEM_INSTRUCTION },
      { role: 'user', content: `SOURCES:\n${context}\n\nQUESTION: ${question}` },
    ],
    temperature: 0.2,
  });

  let payload;
  for (let attempt = 0; attempt <= 3; attempt++) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body,
    });
    const responseBody = await response.text();
    try {
      payload = JSON.parse(responseBody);
    } catch {
      payload = null;
    }

    if (response.status === 429 && attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
      continue;
    }
    if (!response.ok) {
      const details = payload?.errors
        ?.map((error) => error.message || JSON.stringify(error))
        .filter(Boolean)
        .join('; ');
      throw new Error(
        `Cloudflare chat request failed (HTTP ${response.status}): ${
          details || payload?.message || responseBody || 'No error details returned'
        }`
      );
    }
    break;
  }

  const generatedAnswer = payload?.choices?.[0]?.message?.content;
  if (typeof generatedAnswer !== 'string') {
    throw new Error('Cloudflare chat response did not contain choices[0].message.content');
  }
  const answer = removeInvalidCitations(generatedAnswer, sources.length);

  return {
    answer,
    sources,
  };
}

export {
  generateAnswer,
  SYSTEM_INSTRUCTION,
};