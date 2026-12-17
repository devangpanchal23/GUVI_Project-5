# Project 05 — AI-Powered Document Q&A Chatbot (RAG)

A Retrieval-Augmented Generation (RAG) chatbot that lets you upload PDF, TXT, and Markdown documents, then ask questions with grounded, cited answers.

## Stack

- **Backend**: Node.js (ESM) + Express
- **Embeddings**: Cloudflare Workers AI (`@cf/baai/bge-base-en-v1.5`, 768-dim)
- **LLM**: Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct-fp8-fast`)
- **Vector Database**: Pinecone
- **Frontend**: React + Vite + Tailwind CSS

## Directory Structure

```text
.
├── README.md
├── .gitignore
├── server/
│   ├── package.json
│   ├── vercel.json
│   ├── .env.example
│   ├── .env
│   ├── api/
│   │   └── index.js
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

1. **Node.js 20+ LTS** — Download from [nodejs.org](https://nodejs.org/)
2. **Cloudflare Workers AI credentials** — Get your account ID and create an API token with Workers AI access in the [Cloudflare dashboard](https://dash.cloudflare.com/)
3. **Pinecone API key** — Get one at [console.pinecone.io](https://console.pinecone.io/)
4. **MongoDB Atlas cluster** — Required for production / Vercel; optional in local dev (falls back to `server/data/documents.json`)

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
| `MONGODB_URI` | [MongoDB Atlas](https://cloud.mongodb.com/) (required in production/Vercel; optional locally) |
| `MONGODB_DB` | MongoDB database name (default: `docqa`) |
| `CLIENT_ORIGIN` | Allowed frontend origin(s), comma-separated (default: `http://localhost:5173`) |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard account ID |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token with Workers AI access |
| `PINECONE_API_KEY` | [Pinecone Console](https://console.pinecone.io/) |
| `PINECONE_INDEX_NAME` | Your Pinecone index name (default: `document-qa`) |

All other variables have safe defaults.

#### 3. Configure the frontend environment

```bash
cd ../client
cp .env.example .env
```

Edit `client/.env` if your backend runs on a different origin (origin only, no `/api`, no trailing slash):

```
VITE_API_URL=http://localhost:5000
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

## MongoDB Atlas Setup (Required for Vercel / Production)

1. Sign in to [MongoDB Atlas](https://cloud.mongodb.com/) and create a free **M0** cluster.
2. Under **Database Access**, create a database user with a username and password (avoid special characters or URL-encode them in the URI).
3. Under **Network Access**, click **Add IP Address** and choose **Allow Access from Anywhere (`0.0.0.0/0`)** so Vercel serverless functions can connect.
4. Click **Connect → Drivers (Node.js)**, copy the connection string, replace `<password>` with your database user's password, and set it as `MONGODB_URI`.

## Deploy on Vercel

Deploy the **server project first**, then the **client project** (because Vite bakes `VITE_API_URL` into the static bundle at build time).

### 1. Server Project (Root Directory: `server`)
Set these Environment Variables in the server Vercel project:

| Variable | Value / Notes |
|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string |
| `MONGODB_DB` | `docqa` (optional, defaults to `docqa`) |
| `CLIENT_ORIGIN` | Deployed client URL (e.g. `https://your-client.vercel.app`, comma-separated if multiple) |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token with Workers AI access |
| `CLOUDFLARE_EMBEDDING_MODEL` | `@cf/baai/bge-base-en-v1.5` |
| `CLOUDFLARE_CHAT_MODEL` | `@cf/meta/llama-3.1-8b-instruct-fp8-fast` |
| `PINECONE_API_KEY` | Pinecone API key |
| `PINECONE_INDEX_NAME` | `document-qa` |
| `PINECONE_NAMESPACE` | `cf-bge-base-v15` |

> **Limits Note:**
> - **Upload limit:** `4 MB` max per file (enforced in client + multer to stay under Vercel's `4.5 MB` serverless request body limit).
> - **Function timeout:** `server/vercel.json` sets `maxDuration: 60` (requires Fluid Compute on Hobby or a Pro plan; legacy Hobby functions cap at `10s`, Pro allows up to `300s`).

### 2. Client Project (Root Directory: `client`)
Set this Environment Variable **before building/deploying**:

| Variable | Value |
|---|---|
| `VITE_API_URL` | `https://your-server-project.vercel.app` |

- **Correct:** `https://your-server-project.vercel.app` (server origin only, no trailing slash, no `/api`)
- **Wrong:** `https://your-server-project.vercel.app/api` or `https://your-server-project.vercel.app/`

> Deploy the **server project first**, then the **client project**. Whenever you change `VITE_API_URL`, trigger a fresh **Redeploy** so Vite rebuilds the bundle with the new origin.

## Troubleshooting `"Failed to fetch"`

| Symptom / Cause | Why it happens | Fix |
|---|---|---|
| Upload > `4.5 MB` on Vercel | Vercel edge rejects payloads over `4.5 MB` with `413` and **no CORS headers**, which browsers report as `Failed to fetch` | Keep files `<= 4 MB` (validated in UI & multer) or move to direct browser uploads to Vercel Blob |
| `CLIENT_ORIGIN` mismatch | Browser blocks cross-origin requests or preflight `OPTIONS` if the deployed client URL isn't in `CLIENT_ORIGIN` | Set `CLIENT_ORIGIN=https://your-client.vercel.app` (no trailing slash) in the server Vercel project and redeploy |
| Missing/stale `VITE_API_URL` | Client fails to connect or hits an old URL baked in at build time | Set `VITE_API_URL=https://your-server.vercel.app` (origin only, no `/api`) in the client Vercel project and **redeploy** |
| Server cold-start crash (`500` / missing CORS) | Missing `MONGODB_URI`, Cloudflare credentials, or Pinecone credentials, or read-only filesystem error | Add all required env vars in Vercel and verify `GET /api/health` returns `configured: true` |

## Environment Variables

### Server (`.env`)

| Variable | Description | Default |
|---|---|---|
| `PORT` | Server port (local only) | `5000` |
| `CLIENT_ORIGIN` | Allowed frontend origin(s), comma-separated | `http://localhost:5173` |
| `NODE_ENV` | Node environment | `development` |
| `MONGODB_URI` | MongoDB Atlas connection string | (required in prod/Vercel) |
| `MONGODB_DB` | MongoDB database name | `docqa` |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID for Workers AI | (required) |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token with Workers AI access | (required) |
| `CLOUDFLARE_EMBEDDING_MODEL` | Embedding model | `@cf/baai/bge-base-en-v1.5` |
| `CLOUDFLARE_CHAT_MODEL` | Chat/completion model | `@cf/meta/llama-3.1-8b-instruct-fp8-fast` |
| `PINECONE_API_KEY` | Pinecone API key | (required) |
| `PINECONE_INDEX_NAME` | Pinecone index name | `document-qa` |
| `PINECONE_NAMESPACE` | Pinecone namespace (isolates Cloudflare embeddings from old vectors) | `cf-bge-base-v15` |
| `PINECONE_ENVIRONMENT` | Pinecone environment | - |
| `SIMILARITY_THRESHOLD` | Min similarity score for retrieval | `0.35` |
| `TOP_K` | Top K results to retrieve | `5` |
| `CHUNK_SIZE` | Text chunk size in characters | `800` |
| `CHUNK_OVERLAP` | Chunk overlap in characters | `150` |

### Client (`.env`)

| Variable | Description | Default |
|---|---|---|
| `VITE_API_URL` | Backend server origin (client appends `/api/...`) | `http://localhost:5000` |

## API Endpoints

### `POST /api/documents/upload`
Upload a PDF, TXT, or MD document (max `4 MB`). Extracts text, chunks it (800 chars, 150 overlap), generates embeddings, indexes vectors in Pinecone, and stores metadata in MongoDB.

**Request**: `multipart/form-data` with `file` field  
**Response**: `{ docId, fileName, size, mimeType, chunkCount, uploadedAt, status }`

### `GET /api/documents`
List all indexed documents from MongoDB (or `documents.json` in local fallback).

**Response**: Array of document metadata objects.

### `DELETE /api/documents/:docId`
Delete a document and its vectors from Pinecone.

### `POST /api/chat`
Ask a question. Retrieves top 5 matches from Pinecone (filtered by optional `docIds`), enforces similarity threshold, and generates a grounded answer with citations.

**Request body**: `{ question: string, docIds?: string[] }`  
**Response**: `{ answer, sources: [{ id, text, fileName, score }], timestamp }`

## How It Works

1. **Ingestion**: User uploads a document (max `4 MB`) → text extracted (PDF via `pdf-parse`, TXT/MD via UTF-8 decode) → split into 800-char chunks with 150-char overlap along sentence boundaries → 768-dim embeddings via Cloudflare Workers AI → upserted to Pinecone with metadata → file metadata saved to MongoDB (`documents` collection).

2. **Query**: User asks a question → question embedded via Cloudflare Workers AI → Pinecone query for top 5 matches (score ≥ 0.35) → context assembled from matching chunks → `@cf/meta/llama-3.1-8b-instruct-fp8-fast` generates an answer with strict anti-hallucination instructions and `[Source N]` citations.

3. **UI**: Sidebar lists uploaded documents with checkboxes for filtering. Chat window shows Q&A with expandable source snippets per citation.

## Architecture Overview

### End-to-End RAG Data Flow

1. **Ingestion & Chunking**: User uploads `.pdf`, `.txt`, or `.md` via the frontend. The backend extracts clean text (PDF via `pdf-parse`, TXT/MD via UTF-8 decode) and splits it into overlapping chunks (800 characters, 150-character overlap) along sentence boundaries, each tagged with `{ docId, fileName, chunkIndex, text }`.

2. **Embedding & Vector Indexing**: Chunk texts are safely batched and embedded via Cloudflare Workers AI (`@cf/baai/bge-base-en-v1.5`) producing 768-dimensional vectors. Vectors are upserted into the `cf-bge-base-v15` Pinecone namespace with metadata `{ docId, fileName, chunkIndex, text }`. Lightweight file metadata is persisted in `server/data/documents.json`.

3. **Grounded Retrieval & Citations**: User questions are embedded and queried against Pinecone for top-5 semantic matches (optionally filtered by selected `docIds`), with a similarity threshold of `>= 0.35`. Matching chunks form the context for `@cf/meta/llama-3.1-8b-instruct-fp8-fast`, which generates a grounded answer under strict anti-hallucination system instructions with inline `[Source N]` citations. The UI renders expandable source snippets per citation.

## Error Handling

- Missing environment variables are validated at startup.
- File type validation restricts uploads to `.pdf`, `.txt`, `.md`.
- Centralized Express error handler returns consistent JSON error responses.
- Frontend displays errors via alerts and UI states.
- Pinecone index is auto-created if it doesn't exist.