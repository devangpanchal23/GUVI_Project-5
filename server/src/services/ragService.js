import { GoogleGenAI } from '@google/genai';

import config, { assertRequiredEnv } from '../config/env.js';

const { gemini, rag } = config;
import { embedQuery } from './embeddingService.js';
import { queryVectors } from './vectorService.js';

let aiClient = null;
function getAiClient() {
  assertRequiredEnv();
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: gemini.apiKey });
  }
  return aiClient;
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

  // 3. Build context from matches
  const sources = matches.map((m, idx) => ({
    id: idx + 1,
    text: m.metadata.text || '',
    fileName: m.metadata.fileName || 'Unknown',
    score: m.score,
    chunkIndex: m.metadata.chunkIndex || 0,
  }));

  const context = sources
    .map((s) => `[Source ${s.id}] ${s.text}`)
    .join('\n\n');

  // 4. Generate answer via Gemini with system instruction and 429 retry
  const maxRetries = 3;
  let response;
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      response = await getAiClient().models.generateContent({
        model: gemini.chatModel,
        contents: [
          {
            role: 'user',
            parts: [
              { text: SYSTEM_INSTRUCTION },
              { text: `\n\nSOURCES:\n${context}\n\nQUESTION: ${question}` },
            ],
          },
        ],
      });
      break;
    } catch (error) {
      lastError = error;
      const isRateLimit =
        error.status === 429 ||
        error.message?.includes('429') ||
        error.message?.includes('rate limit');
      if (!isRateLimit || attempt === maxRetries) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, Math.pow(2, attempt) * 1000)
      );
    }
  }
  if (!response) throw lastError;

  const answer = response.text || 'No answer generated.';

  return {
    answer,
    sources,
  };
}

export {
  generateAnswer,
  SYSTEM_INSTRUCTION,
};