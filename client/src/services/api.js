export const MAX_FILE_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB
export const ALLOWED_EXTENSIONS = ['.pdf', '.txt', '.md'];

/**
 * Normalizes a server base URL to its origin (no trailing slash, no trailing /api)
 * so appending `/api/...` never produces double slashes or `/api/api/...`.
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeBaseUrl(rawUrl = '') {
  return String(rawUrl)
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '')
    .replace(/\/+$/, '');
}

/**
 * Builds a full API endpoint URL using VITE_API_URL as the server origin.
 * @param {string} path - Path starting with `/api/...`
 * @returns {string}
 */
export function buildApiUrl(path) {
  const baseUrl = normalizeBaseUrl(import.meta.env.VITE_API_URL || '');
  if (!baseUrl) {
    throw new Error(
      'VITE_API_URL is not configured. Set VITE_API_URL to your server origin (for example https://your-server.vercel.app) and redeploy.'
    );
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${normalizedPath}`;
}

async function parseErrorMessage(response, fallback) {
  const errorData = await response.json().catch(() => ({}));
  return errorData.error?.message || fallback;
}

/**
 * Uploads a document file to the server.
 * Note: Do NOT set Content-Type manually so the browser includes the multipart boundary.
 * @param {File} file
 * @returns {Promise<{docId: string, fileName: string, chunkCount: number, status: string}>}
 */
export async function uploadDocument(file) {
  const url = buildApiUrl('/api/documents/upload');
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(url, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, `Upload failed (HTTP ${response.status})`));
  }

  const data = await response.json();
  return data.data;
}

/**
 * Fetches the list of all indexed documents.
 * @returns {Promise<Array<{id: string, fileName: string, uploadDate: string, chunkCount: number, status: string}>>}
 */
export async function fetchDocuments() {
  const url = buildApiUrl('/api/documents');
  try {
    const response = await fetch(url, {
      method: 'GET',
    });

    if (!response.ok) {
      const msg = await parseErrorMessage(response, 'Failed to fetch documents');
      throw new Error(msg);
    }

    const data = await response.json();
    return data.data || [];
  } catch (err) {
    console.error(`Failed to load documents from ${url}:`, err.message || err);
    throw err;
  }
}

/**
 * Deletes a document by its ID.
 * @param {string} docId
 * @returns {Promise<void>}
 */
export async function deleteDocument(docId) {
  const url = buildApiUrl(`/api/documents/${docId}`);
  const response = await fetch(url, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to delete document'));
  }
}

/**
 * Sends a chat question and receives a grounded answer with sources.
 * @param {string} question
 * @param {string[]} [docIds]
 * @returns {Promise<{answer: string, sources: Array<{id: number, text: string, fileName: string, score: number}>}>}
 */
export async function sendChat(question, docIds = []) {
  const url = buildApiUrl('/api/chat');
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ question, docIds }),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to get answer'));
  }

  const data = await response.json();
  return data.data;
}
