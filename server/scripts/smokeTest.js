import fs from 'fs';

const BASE_URL = 'http://localhost:5000';

async function main() {
  // a. GET /api/health — verify HTTP 200
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const healthBody = await healthRes.json();
  console.log(`[1/4] GET /api/health → ${healthRes.status}`);
  console.log(`    Response: ${JSON.stringify(healthBody)}`);
  if (healthRes.status !== 200) {
    throw new Error(`Health check failed with status ${healthRes.status}`);
  }

  // b. POST /api/documents/upload — upload a small in-memory .txt sample
  const sampleText =
    'Project 05 uses Cloudflare Workers AI 768-dimension embeddings and Pinecone cosine similarity for grounded Q&A.';
  const blob = new Blob([sampleText], { type: 'text/plain' });
  const formData = new FormData();
  formData.append('file', blob, 'smoke-test-document.txt');

  const uploadRes = await fetch(`${BASE_URL}/api/documents/upload`, {
    method: 'POST',
    body: formData,
  });

  const uploadBody = await uploadRes.json();
  console.log(`[2/4] POST /api/documents/upload → ${uploadRes.status}`);
  console.log(`    Response: ${JSON.stringify(uploadBody)}`);

  if (!uploadRes.ok || !uploadBody.success) {
    throw new Error(`Document upload failed: ${uploadRes.status}`);
  }

  const docId = uploadBody.data.docId;
  console.log(`    Captured docId: ${docId}`);
  console.log(`    Chunk count: ${uploadBody.data.chunkCount}`);

  // c. POST /api/chat — send a question about the uploaded document
  const chatRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: 'What embedding dimension and similarity metric does Project 05 use?',
      docIds: [docId],
    }),
  });

  const chatBody = await chatRes.json();
  console.log(`[3/4] POST /api/chat → ${chatRes.status}`);
  console.log(`    Answer: ${chatBody.data?.answer || 'N/A'}`);
  console.log(`    Sources: ${JSON.stringify(chatBody.data?.sources || [])}`);

  if (!chatRes.ok || !chatBody.success) {
    throw new Error(`Chat request failed: ${chatRes.status}`);
  }

  // d. DELETE /api/documents/:docId — clean up the test document
  const deleteRes = await fetch(`${BASE_URL}/api/documents/${docId}`, {
    method: 'DELETE',
  });
  const deleteBody = await deleteRes.json();
  console.log(`[4/4] DELETE /api/documents/${docId} → ${deleteRes.status}`);
  console.log(`    Response: ${JSON.stringify(deleteBody)}`);

  if (!deleteRes.ok || !deleteBody.success) {
    throw new Error(`Document deletion failed: ${deleteRes.status}`);
  }

  console.log('\n✅ All smoke tests passed!');
}

main().catch((err) => {
  console.error('\n❌ Smoke test failed:', err.message);
  process.exit(1);
});