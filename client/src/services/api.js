const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

/**
 * Uploads a document file to the server.
 * @param {File} file
 * @returns {Promise<{docId: string, fileName: string, chunkCount: number, status: string}>}
 */
export async function uploadDocument(file) {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${API_URL}/documents/upload`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'Failed to upload document');
  }

  const data = await response.json();
  return data.data;
}

/**
 * Fetches the list of all indexed documents.
 * @returns {Promise<Array<{id: string, fileName: string, uploadDate: string, chunkCount: number, status: string}>>}
 */
export async function fetchDocuments() {
  const response = await fetch(`${API_URL}/documents`, {
    method: 'GET',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'Failed to fetch documents');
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
  const response = await fetch(`${API_URL}/documents/${docId}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'Failed to delete document');
  }
}

/**
 * Sends a chat question and receives a grounded answer with sources.
 * @param {string} question
 * @param {string[]} [docIds]
 * @returns {Promise<{answer: string, sources: Array<{id: number, text: string, fileName: string, score: number}>}>}
 */
export async function sendChat(question, docIds = []) {
  const response = await fetch(`${API_URL}/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ question, docIds }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'Failed to get answer');
  }

  const data = await response.json();
  return data.data;
}