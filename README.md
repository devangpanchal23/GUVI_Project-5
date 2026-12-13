# Project 05 — AI-Powered Document Q&A Chatbot (RAG)

A Retrieval-Augmented Generation (RAG) chatbot that lets you upload PDF, TXT, and Markdown documents, then ask questions with grounded, cited answers.

## Stack

- **Backend**: Node.js (ESM) + Express
- **Embeddings**: Google Gemini (`gemini-embedding-001`, 768-dim)
- **LLM**: Google Gemini (`gemini-2.5-flash`)
- **Vector Database**: Pinecone
- **Frontend**: React + Vite + Tailwind CSS

## Directory Structure

```text
.
├── README.md
├── .gitignore
├── server/
│   ├── package.json
│   ├── .env.example
│   ├── .env
│   ├── data/
│   │   └── documents.json
│   ├── scripts/
│   │   └── smokeTest.js
│   └── src/
│       ├── index.js
│       ├── config/
│       │   └── env.js
│       ├── middleware/
│       │   └── errorHandler.js
│       ├── services/
│       │   ├── registryService.js
│       │   ├── parserService.js
│       │   ├── embeddingService.js
│       │   ├── vectorService.js
│       │   └── ragService.js
│       └── routes/
│           ├── documentRoutes.js
│           └── chatRoutes.js
└── client/
    ├── package.json
    ├── index.html
    ├── .env.example
    ├── .env
    ├── tailwind.config.js
    ├── postcss.config.js
    └── src/
        ├── main.jsx
        ├── index.css
        ├── App.jsx
        ├── services/
        │   └── api.js
        └── components/
            ├── DocumentSidebar.jsx
            ├── ChatWindow.jsx
            └── CitationBadge.jsx
```

## Running on Your Target PC

### Prerequisites

1. **Node.js 22+ LTS** — Download from [nodejs.org](https://nodejs.org/)
2. **Google AI Studio API key** — Get one at [makersuite.google.com/app/apikey](https://makersuite.google.com/app/apikey)
3. **Pinecone API key** — Get one at [console.pinecone.io](https://console.pinecone.io/)

### Step-by-Step Setup

#### 1. Copy the project folder

Copy the entire `project05` folder to your target PC.

#### 2. Configure the backend environment

```bash
cd project05/server
cp .env.example .env
```

Edit `server/.env` and replace the placeholder values with your actual keys:

| Variable | Where to get it |
|---|---|
| `GEMINI_API_KEY` | [Google AI Studio](https://makersuite.google.com/app/apikey) |
| `PINECONE_API_KEY` | [Pinecone Console](https://console.pinecone.io/) |
| `PINECONE_INDEX_NAME` | Your Pinecone index name (default: `document-qa`) |

All other variables have safe defaults.

#### 3. Configure the frontend environment

```bash
cd ../client
cp .env.example .env
```

Edit `client/.env` if your backend runs on a different URL:

```
VITE_API_URL=http://localhost:5000/api
```

#### 4. Install dependencies

```bash
# In the server folder:
cd project05/server
npm install

# In the client folder:
cd project05/client
npm install
```

#### 5. Start the application

**Terminal 1 — Backend:**
```bash
cd project05/server
npm run dev
```
The backend will run on `http://localhost:5000`.

**Terminal 2 — Frontend:**
```bash
cd project05/client
npm run dev
```
The frontend will run on `http://localhost:5173`.

Open your browser to `http://localhost:5173`.

#### 6. Run the smoke test (optional, verifies the full RAG pipeline)

```bash
cd project05/server
npm run smoke-test
```

This uploads a test document, asks a question, verifies the answer with citations, and cleans up.

## Environment Variables

### Server (`.env`)

| Variable | Description | Default |
|---|---|---|
| `PORT` | Server port | `5000` |
| `CLIENT_URL` | Frontend origin for CORS | `http://localhost:5173` |
| `NODE_ENV` | Node environment | `development` |
| `GEMINI_API_KEY` | Google Gemini API key | (required) |
| `GEMINI_EMBEDDING_MODEL` | Embedding model | `gemini-embedding-001` |
| `GEMINI_CHAT_MODEL` | Chat/completion model | `gemini-2.5-flash` |
| `EMBEDDING_DIMENSION` | Embedding dimension | `768` |
| `PINECONE_API_KEY` | Pinecone API key | (required) |
| `PINECONE_INDEX_NAME` | Pinecone index name | `document-qa` |
| `PINECONE_NAMESPACE` | Pinecone namespace | `default` |
| `PINECONE_ENVIRONMENT` | Pinecone environment | - |
| `SIMILARITY_THRESHOLD` | Min similarity score for retrieval | `0.35` |
| `TOP_K` | Top K results to retrieve | `5` |
| `CHUNK_SIZE` | Text chunk size in characters | `800` |
| `CHUNK_OVERLAP` | Chunk overlap in characters | `150` |

### Client (`.env`)

| Variable | Description | Default |
|---|---|---|
| `VITE_API_URL` | Backend API base URL | `http://localhost:5000/api` |

## API Endpoints

### `POST /api/documents/upload`
Upload a PDF, TXT, or MD document. Extracts text, chunks it (800 chars, 150 overlap), generates embeddings, and indexes in Pinecone.

**Request**: `multipart/form-data` with `file` field  
**Response**: `{ docId, fileName, chunkCount, status }`

### `GET /api/documents`
List all indexed documents from `documents.json`.

**Response**: Array of document metadata objects.

### `DELETE /api/documents/:docId`
Delete a document and its vectors from Pinecone.

### `POST /api/chat`
Ask a question. Retrieves top 5 matches from Pinecone (filtered by optional `docIds`), enforces similarity threshold, and generates a grounded answer with citations.

**Request body**: `{ question: string, docIds?: string[] }`  
**Response**: `{ answer, sources: [{ id, text, fileName, score }], timestamp }`

## How It Works

1. **Ingestion**: User uploads a document → text extracted (PDF via `pdf-parse`, TXT/MD via UTF-8 decode) → split into 800-char chunks with 150-char overlap along sentence boundaries → 768-dim embeddings via Gemini → upserted to Pinecone with metadata → file metadata saved to `documents.json`.

2. **Query**: User asks a question → question embedded via Gemini → Pinecone query for top 5 matches (score ≥ 0.35) → context assembled from matching chunks → Gemini 2.5 Flash generates answer with strict anti-hallucination instructions and `[Source N]` citations.

3. **UI**: Sidebar lists uploaded documents with checkboxes for filtering. Chat window shows Q&A with expandable source snippets per citation.

## Architecture Overview

### End-to-End RAG Data Flow

1. **Ingestion & Chunking**: User uploads `.pdf`, `.txt`, or `.md` via the frontend. The backend extracts clean text (PDF via `pdf-parse`, TXT/MD via UTF-8 decode) and splits it into overlapping chunks (800 characters, 150-character overlap) along sentence boundaries, each tagged with `{ docId, fileName, chunkIndex, text }`.

2. **Embedding & Vector Indexing**: Chunk texts are batched (10 at a time) and embedded via `@google/genai` (`gemini-embedding-001`) producing 768-dimensional vectors. Vectors are upserted into Pinecone with metadata `{ docId, fileName, chunkIndex, text }`. Lightweight file metadata is persisted in `server/data/documents.json`.

3. **Grounded Retrieval & Citations**: User questions are embedded and queried against Pinecone for top-5 semantic matches (optionally filtered by selected `docIds`), with a similarity threshold of `>= 0.35`. Matching chunks form the context for `gemini-2.5-flash`, which generates a grounded answer under strict anti-hallucination system instructions with inline `[Source N]` citations. The UI renders expandable source snippets per citation.

## Error Handling

- Missing environment variables are validated at startup.
- File type validation restricts uploads to `.pdf`, `.txt`, `.md`.
- Centralized Express error handler returns consistent JSON error responses.
- Frontend displays errors via alerts and UI states.
- Pinecone index is auto-created if it doesn't exist.