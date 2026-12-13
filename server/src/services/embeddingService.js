import { GoogleGenAI } from '@google/genai';

import config, { assertRequiredEnv } from '../config/env.js';

const { gemini } = config;

let aiClient = null;
function getAiClient() {
  assertRequiredEnv();
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: gemini.apiKey });
  }
  return aiClient;
}

/**
 * Generates embeddings for an array of texts in batches.
 * Uses the Gemini embedding model (gemini-embedding-001).
 * Includes retry handling for 429 rate limits with exponential backoff.
 * @param {string[]} texts
 * @returns {Promise<number[][]>} array of embedding vectors (768-dimensional)
 */
async function embedTexts(texts) {
  if (!texts || texts.length === 0) {
    return [];
  }

  const embeddings = [];
  const batchSize = 10;
  const maxRetries = 3;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);

    const results = await Promise.all(
      batch.map(async (text) => {
        let lastError;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            const response = await getAiClient().models.embedContent({
              model: gemini.embeddingModel,
              contents: [{ parts: [{ text }] }],
              config: {
                outputDimensionality: gemini.embeddingDimension,
              },
            });

            const embedding = response.embeddings[0].values;
            if (!embedding || embedding.length !== gemini.embeddingDimension) {
              throw new Error(
                `Unexpected embedding dimension: expected ${gemini.embeddingDimension}, got ${
                  embedding ? embedding.length : 0
                }`
              );
            }
            return embedding;
          } catch (error) {
            lastError = error;
            const isRateLimit =
              error.status === 429 ||
              error.message?.includes('429') ||
              error.message?.includes('rate limit');
            if (!isRateLimit || attempt === maxRetries) {
              throw error;
            }
            // Exponential backoff: 1s, 2s, 4s
            await new Promise((resolve) =>
              setTimeout(resolve, Math.pow(2, attempt) * 1000)
            );
          }
        }
        throw lastError;
      })
    );

    embeddings.push(...results);
  }

  return embeddings;
}

/**
 * Generates a single embedding for a query text.
 * @param {string} text
 * @returns {Promise<number[]>}
 */
async function embedQuery(text) {
  const [embedding] = await embedTexts([text]);
  return embedding;
}

export {
  embedTexts,
  embedQuery,
};