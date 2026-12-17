import config from '../config/env.js';

const EMBEDDING_DIMENSION = 768;
const MAX_BATCH_SIZE = 10;
const MAX_REQUEST_BYTES = 100_000;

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

function getResponseError(payload, body, status) {
  const cloudflareErrors = payload?.errors
    ?.map((error) => error.message || JSON.stringify(error))
    .filter(Boolean)
    .join('; ');
  const detail = cloudflareErrors || payload?.message || body || 'No error details returned';
  return new Error(`Cloudflare embedding request failed (HTTP ${status}): ${detail}`);
}

async function requestEmbeddings(texts) {
  const { accountId, apiToken } = getCloudflareCredentials();
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${config.cloudflare.embeddingModel}`;
  const body = JSON.stringify({ text: texts, pooling: 'cls' });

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
    let payload;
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
      throw getResponseError(payload, responseBody, response.status);
    }
    if (!Array.isArray(payload?.result?.data)) {
      throw new Error('Cloudflare embedding response did not contain result.data');
    }

    const embeddings = payload.result.data;
    if (
      embeddings.length !== texts.length ||
      embeddings.some((embedding) =>
        !Array.isArray(embedding) ||
        embedding.length !== EMBEDDING_DIMENSION ||
        embedding.some((value) => typeof value !== 'number' || !Number.isFinite(value))
      )
    ) {
      throw new Error(
        `Unexpected Cloudflare embedding response: expected ${texts.length} vectors of ${EMBEDDING_DIMENSION} finite numbers`
      );
    }
    return embeddings;
  }
  throw new Error('Cloudflare embedding request exhausted retries');
}

/**
 * Generates embeddings for an array of texts in batches.
 * Uses Cloudflare Workers AI embeddings, in payload-limited batches.
 * @param {string[]} texts
 * @returns {Promise<number[][]>} array of embedding vectors (768-dimensional)
 */
async function embedTexts(texts) {
  if (texts == null || texts.length === 0) return [];
  if (!Array.isArray(texts) || texts.some((text) => typeof text !== 'string')) {
    throw new TypeError('embedTexts expects an array of strings');
  }

  const batches = [];
  let batch = [];
  const encoder = new TextEncoder();
  for (const text of texts) {
    const textBytes = encoder.encode(
      JSON.stringify({ text: [text], pooling: 'cls' })
    ).byteLength;
    if (textBytes > MAX_REQUEST_BYTES) {
      throw new Error(
        `Embedding text exceeds the ${MAX_REQUEST_BYTES}-byte Cloudflare request payload limit`
      );
    }
    const candidate = [...batch, text];
    const candidateBytes = encoder.encode(
      JSON.stringify({ text: candidate, pooling: 'cls' })
    ).byteLength;
    if (candidateBytes > MAX_REQUEST_BYTES || candidate.length > MAX_BATCH_SIZE) {
      batches.push(batch);
      batch = [text];
    } else {
      batch = candidate;
    }
  }
  if (batch.length > 0) batches.push(batch);

  const embeddings = [];
  for (const currentBatch of batches) {
    embeddings.push(...(await requestEmbeddings(currentBatch)));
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