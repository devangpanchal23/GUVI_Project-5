const RAW_API_URL = import.meta.env.VITE_API_URL || '';
const API_URL = RAW_API_URL.replace(/\/$/, '');

export const MAX_FILE_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB
export const ALLOWED_EXTENSIONS = ['.pdf', '.txt', '.md'];

function getApiUrl() {
  if (!API_URL) {
    throw new Error(
      'VITE_API_URL is not configured. Add VITE_API_URL to your client Vercel Environment Variables (e.g. https://<your-server>.vercel.app/api) and redeploy.'
    );
  }
  return API_URL;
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
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${getApiUrl()}/documents/upload`, {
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
  const response = await fetch(`${getApiUrl()}/documents`, {
    method: 'GET',
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to fetch documents'));
  }

  const data = await response.json();
  return data.data || [];
}

/**
 * Deletes a document by its ID.
 * @param {string} docId
 * @returns {Promise<void>}
 */
export async function deleteDocument(docId) {
  const response = await fetch(`${getApiUrl()}/documents/${docId}`, {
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
  const response = await fetch(`${getApiUrl()}/chat`, {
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
