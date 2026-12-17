import config from '../config/env.js';

const { cloudflare, rag } = config;
import { embedQuery } from './embeddingService.js';
import { fetchDocChunks, queryVectors } from './vectorService.js';
import { loadDocuments } from './registryService.js';

const BROAD_QUERY_PATTERN =
  /\b(?:all|every|list|summari[sz]e|summary|overview|entire|whole|full|how\s+many|projects|topics|sections|outline|compare|total|describe\s+each)\b/i;
const CONTEXT_SOURCE_OVERHEAD = 32;

function isBroadQuery(question) {
  return BROAD_QUERY_PATTERN.test(question);
}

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

function truncateContextText(text, maxChars) {
  if (text.length <= maxChars) return text;
  const suffix = ' …[truncated]';
  if (maxChars <= suffix.length) return '…'.slice(0, maxChars);

  const contentLimit = maxChars - suffix.length;
  let end = -1;
  for (const match of text.matchAll(/[.!?](?=\s|$)/g)) {
    const sentenceEnd = match.index + 1;
    if (sentenceEnd > contentLimit) break;
    end = sentenceEnd;
  }
  if (end < 0) end = text.lastIndexOf(' ', contentLimit);
  if (end <= 0) end = maxChars - suffix.length;
  return `${text.slice(0, end).trimEnd()}${suffix}`;
}

function packMatches(matches, maxContextChars) {
  const budget = Math.max(0, maxContextChars);
  const sectionGroups = new Map();

  for (const match of matches) {
    const metadata = match.metadata || {};
    const sectionTitle = metadata.sectionTitle || 'General';
    const sectionKey = `${metadata.docId || ''}\u0000${sectionTitle}`;
    if (!sectionGroups.has(sectionKey)) sectionGroups.set(sectionKey, []);
    sectionGroups.get(sectionKey).push(match);
  }

  const groups = Array.from(sectionGroups.values());
  if (groups.length === 0 || budget <= CONTEXT_SOURCE_OVERHEAD) return [];

  const maxCoverageGroups = Math.floor(budget / (CONTEXT_SOURCE_OVERHEAD + 1));
  if (maxCoverageGroups === 0) return [];
  const coverageCount = Math.min(groups.length, maxCoverageGroups);
  const coverageGroups =
    coverageCount === groups.length
      ? groups
      : Array.from({ length: coverageCount }, (_, index) => {
          const groupIndex =
            coverageCount === 1
              ? Math.floor((groups.length - 1) / 2)
              : Math.round((index * (groups.length - 1)) / (coverageCount - 1));
          return groups[groupIndex];
        });
  const perSectionAllowance =
    Math.floor(budget / coverageGroups.length) - CONTEXT_SOURCE_OVERHEAD;

  const selected = [];
  const selectedMatches = new Set();
  const selectedGroups = new Set();
  let usedChars = 0;

  for (const group of coverageGroups) {
    const match = group[0];
    const originalText = String(match.metadata?.text || '');
    if (!originalText) continue;

    const text = truncateContextText(originalText, perSectionAllowance);
    selected.push({
      ...match,
      metadata: { ...match.metadata, text },
    });
    selectedMatches.add(match);
    selectedGroups.add(group);
    usedChars += text.length + CONTEXT_SOURCE_OVERHEAD;
  }

  for (const group of groups) {
    if (selectedGroups.has(group)) continue;
    const match = group[0];
    const text = String(match.metadata?.text || '');
    const cost = text.length + CONTEXT_SOURCE_OVERHEAD;
    if (text && usedChars + cost <= budget) {
      selected.push(match);
      selectedMatches.add(match);
      usedChars += cost;
    }
  }

  const maxGroupLength = groups.reduce(
    (maximum, group) => Math.max(maximum, group.length),
    0
  );
  for (let depth = 1; depth < maxGroupLength; depth++) {
    for (const group of groups) {
      const match = group[depth];
      if (!match || selectedMatches.has(match)) continue;

      const text = String(match.metadata?.text || '');
      const cost = text.length + CONTEXT_SOURCE_OVERHEAD;
      if (text && usedChars + cost <= budget) {
        selected.push(match);
        selectedMatches.add(match);
        usedChars += cost;
      }
    }
  }

  return sortMatchesByDocumentOrder(selected);
}

/**
 * Processes a user question: retrieves relevant chunks, generates a grounded answer.
 * @param {string} question
 * @param {string[]} [docIds] optional filter by document IDs
 * @returns {Promise<{answer: string, sources: Array<{id: number, text: string, fileName: string, score: number|null}>}>}
 */
async function generateAnswer(question, docIds = []) {
  const queryEmbedding = await embedQuery(question);
  const selectedDocIds = Array.isArray(docIds) ? docIds : [];
  const broadQuery = isBroadQuery(question);
  let matches;

  if (broadQuery) {
    let fullDocumentIds = selectedDocIds;
    if (fullDocumentIds.length === 0) {
      const activeDocuments = await loadDocuments();
      if (activeDocuments.length === 1) {
        const onlyDocumentId = activeDocuments[0].docId || activeDocuments[0].id;
        if (onlyDocumentId) fullDocumentIds = [onlyDocumentId];
      }
    }

    matches =
      fullDocumentIds.length > 0
        ? await fetchDocChunks(fullDocumentIds)
        : await queryVectors(queryEmbedding, { topK: rag.broadTopK });
  } else {
    const relevantMatches = await queryVectors(queryEmbedding, {
      topK: rag.topK,
      docIds: selectedDocIds,
    });
    matches = relevantMatches.filter(
      (match) =>
        typeof match.score === 'number' && match.score >= rag.similarityThreshold
    );
  }

  if (matches.length === 0) {
    return {
      answer: "I couldn't find information about that in the uploaded documents.",
      sources: [],
    };
  }

  const orderedMatches = sortMatchesByDocumentOrder(deduplicateMatches(matches));
  const packedMatches = packMatches(orderedMatches, rag.maxContextChars);
  if (packedMatches.length === 0) {
    throw new Error('MAX_CONTEXT_CHARS is too small to include source context');
  }

  // Assign citation numbers only after reading-order sorting and context packing.
  const sources = packedMatches.map((m, idx) => ({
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
  if (context.length > rag.maxContextChars) {
    throw new Error('Packed RAG context exceeded MAX_CONTEXT_CHARS');
  }

  const { accountId, apiToken } = getCloudflareCredentials();
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
  const systemInstruction = broadQuery
    ? `${SYSTEM_INSTRUCTION}\n\nFor this broad question, cover every distinct item or project present in the provided sources, in source order. Cite each item with its corresponding [Source N].`
    : SYSTEM_INSTRUCTION;
  const body = JSON.stringify({
    model: cloudflare.chatModel,
    messages: [
      { role: 'system', content: systemInstruction },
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
  isBroadQuery,
  SYSTEM_INSTRUCTION,
};