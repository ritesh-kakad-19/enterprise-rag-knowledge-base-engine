<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/header/graph.svg?title=Enterprise%20RAG%20Knowledge%20Base%20Engine&subtitle=Secure%20document%20ingestion%2C%20semantic%20search%2C%20and%20cited%20AI%20answers&mode=dark" />
  <img alt="Enterprise RAG Knowledge Base Engine" src="https://shieldcn.dev/header/graph.svg?title=Enterprise%20RAG%20Knowledge%20Base%20Engine&subtitle=Secure%20document%20ingestion%2C%20semantic%20search%2C%20and%20cited%20AI%20answers&mode=light" />
</picture>

<p><strong>A TypeScript backend for uploading knowledge documents, processing them asynchronously, and answering questions with retrieval-augmented generation (RAG).</strong></p>

<p>
  <a href="https://github.com/ritesh-kakad-19/enterprise-rag-knowledge-base-engine">
    <img alt="GitHub stars" src="https://shieldcn.dev/github/stars/ritesh-kakad-19/enterprise-rag-knowledge-base-engine.svg?variant=secondary" />
  </a>
  <a href="https://github.com/ritesh-kakad-19/enterprise-rag-knowledge-base-engine/commits">
    <img alt="Last commit" src="https://shieldcn.dev/github/last-commit/ritesh-kakad-19/enterprise-rag-knowledge-base-engine.svg?variant=secondary" />
  </a>
  <a href="https://www.typescriptlang.org/">
    <img alt="TypeScript" src="https://shieldcn.dev/badge/language-TypeScript-3178C6.svg?logo=typescript&logoColor=white" />
  </a>
  <a href="https://expressjs.com/">
    <img alt="Express 5" src="https://shieldcn.dev/badge/backend-Express%205-000000.svg?logo=express&logoColor=white" />
  </a>
  <a href="https://github.com/pgvector/pgvector">
    <img alt="PostgreSQL and pgvector" src="https://shieldcn.dev/badge/vector%20store-PostgreSQL%20%2B%20pgvector-4169E1.svg?logo=postgresql&logoColor=white" />
  </a>
</p>

</div>

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Technology Stack](#technology-stack)
- [System Architecture & Workflow](#system-architecture--workflow)
- [Project Folder Structure](#project-folder-structure)
- [Installation & Setup](#installation--setup)
- [Environment Variables](#environment-variables)
- [API Documentation](#api-documentation)
- [API Testing with Postman](#api-testing-with-postman)
- [Testing](#testing)
- [Operational Notes](#operational-notes)
- [License](#license)

## Overview

**Enterprise RAG Knowledge Base Engine** is a backend service that turns uploaded documents into a searchable knowledge base. It authenticates users, accepts PDF/DOCX/TXT uploads, extracts and chunks document text, generates embeddings with Google Gemini, stores vectors in PostgreSQL (`pgvector`), and answers user questions using semantic retrieval plus LLM generation with source citations.

The project is designed around practical production concerns: asynchronous document processing with BullMQ/Redis, per-user duplicate-document detection, transactional chunk reuse for identical content, worker lease/heartbeat protection, and retry-aware failure handling.

## Key Features

- **JWT authentication & role-aware access**
  - User registration and login with bcrypt password hashing.
  - Bearer-token protected endpoints.
  - Role support (`admin`, `member`) with an admin-only route example.

- **Secure document ingestion**
  - `multipart/form-data` upload endpoint for a single `document` file.
  - Supports **PDF**, **DOCX**, and **TXT** files (10 MB max).
  - Validates extension, MIME type, and actual file content before processing.
  - Stores uploaded files on disk with generated UUID filenames.

- **Duplicate-aware document handling**
  - Computes a SHA-256 content hash per upload.
  - Detects duplicate content for the same user.
  - Reuses existing chunks/embeddings from completed duplicates without calling Gemini again.
  - Handles pending/processing duplicate scenarios and propagates final failures to pending duplicates.

- **Asynchronous document processing pipeline**
  - Upload API enqueues background jobs in BullMQ.
  - Dedicated worker process extracts text, chunks content, generates embeddings, and stores results.
  - Uses processing claim/lease token + heartbeat renewal to reduce stale-worker conflicts.
  - Configurable retry/backoff behavior for job failures.

- **Vector storage & semantic retrieval**
  - Stores chunk text and embeddings in PostgreSQL with `pgvector`.
  - Uses an HNSW cosine index for similarity search.
  - Supports top-K semantic search scoped to the authenticated user, with optional document filtering.

- **RAG answer generation with citations**
  - Retrieves relevant chunks for a user query.
  - Builds grounded prompt context from retrieved sources.
  - Generates an answer using Gemini.
  - Returns the answer with validated source citations (chunk/document metadata and similarity distance).

## Technology Stack

| Layer | Technologies |
|---|---|
| Language / Runtime | TypeScript, Node.js, ESM |
| Web Framework | Express 5 |
| Database | PostgreSQL 17 + `pgvector` |
| Queue / Cache | Redis 7, BullMQ, ioredis |
| AI / Embeddings | Google Gemini (`@google/genai`) |
| Auth / Security | JWT (`jsonwebtoken`), bcryptjs, Zod validation |
| File Upload & Parsing | Multer, file-type, pdfjs-dist, mammoth |
| Logging / Utilities | Pino, dotenv |
| Dev Tooling | tsx, TypeScript compiler |

## System Architecture & Workflow

### High-level architecture

```text
Client
  │
  ├── Auth API (register/login)
  │
  ├── Document Upload API
  │      ├── Validate file (type/content/size)
  │      ├── Store metadata + SHA-256 hash (PostgreSQL)
  │      ├── Duplicate check (same user + content hash)
  │      └── Enqueue processing job (BullMQ/Redis)
  │
  └── RAG Query API
         ├── Embed query (Gemini)
         ├── Semantic search (PostgreSQL + pgvector)
         ├── Build context + prompt
         ├── Generate grounded answer (Gemini)
         └── Return answer + cited sources

Background Worker (separate process)
  ├── Claim document for processing (lease/token)
  ├── Extract text (PDF/DOCX/TXT)
  ├── Clean and chunk text
  ├── Generate chunk embeddings (Gemini)
  ├── Store chunks + vectors (PostgreSQL)
  ├── Mark document completed/failed
  └── Reuse/copy results for pending duplicates when applicable
```

### Document processing workflow

1. A user uploads a document to `POST /api/v1/documents/upload`.
2. The API validates the file and stores document metadata in PostgreSQL.
3. The service computes a SHA-256 hash and checks for an existing document with the same content (same user).
4. If no duplicate exists, a BullMQ job is queued for background processing.
5. The worker claims the document, extracts and cleans text, chunks it, generates embeddings, and stores chunk vectors.
6. On completion, the document is marked `completed`; pending duplicates can reuse stored chunks.
7. If processing fails permanently, duplicate handling logic marks related pending duplicates as failed with an error message.

### RAG query workflow

1. A user sends a question to `POST /api/v1/rag/query`.
2. The service validates input (`query`, optional `topK`, optional `documentId`).
3. Semantic search retrieves the most relevant chunks for that user.
4. The system builds a context block and prompt, then calls Gemini to generate an answer.
5. The API returns the answer and the cited source chunks used in the response.

## Project Folder Structure

```text
.
├── database/
│   └── migrations/                 # SQL migrations (users, documents, chunks, pgvector/HNSW, processing fields)
├── documentation/                  # Internal project notes/documentation assets
├── src/
│   ├── app.ts                      # Express app setup and route mounting
│   ├── server.ts                   # Server bootstrap
│   ├── config/                     # Env, DB, Redis, Gemini, multer, chunking/search config
│   ├── middleware/                 # Auth and centralized error handling
│   ├── modules/
│   │   ├── auth/                   # Register/login, JWT auth service, validation
│   │   ├── documents/              # Upload flow, metadata, extraction, repository logic
│   │   ├── embeddings/             # Embedding generation, vector utils, semantic search
│   │   ├── queue/                  # BullMQ queue and document-processing worker
│   │   └── rag/                    # Context building, prompt/generation, citations, RAG API
│   ├── scripts/                    # Manual test/debug scripts for pipeline components
│   ├── utils/                      # Logger, ApiError, async handler
│   └── workers/
│       └── document-processing.worker.ts  # Worker process entrypoint
├── storage/
│   └── uploads/                    # Uploaded document files (runtime storage)
├── tests/                          # Test folder (project workspace)
├── docker-compose.yml              # PostgreSQL (pgvector) + Redis services
├── .env.example                    # Example environment configuration
├── package.json
└── tsconfig.json
```

## Installation & Setup

### Prerequisites

- **Node.js** (compatible with the project dependencies)
- **npm**
- **Docker** and **Docker Compose** (recommended for PostgreSQL + Redis)
- A **Google Gemini API key**

### 1. Clone the repository

```bash
git clone https://github.com/ritesh-kakad-19/enterprise-rag-knowledge-base-engine.git
cd enterprise-rag-knowledge-base-engine
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file from the example and update the values:

```bash
# Windows (PowerShell)
Copy-Item .env.example .env

# macOS/Linux
cp .env.example .env
```

At minimum, set:
- `GEMINI_API_KEY`
- `JWT_ACCESS_SECRET` (at least 32 characters)
- `REDIS_PASSWORD` (and keep it consistent with Docker/Redis config)

### 4. Start infrastructure services (PostgreSQL + Redis)

```bash
docker compose up -d
```

This starts:
- PostgreSQL with `pgvector` (`pgvector/pgvector:0.8.7-pg17`)
- Redis (`redis:7-alpine`) with password auth and AOF enabled

### 5. Run database migrations

Apply the SQL files in `database/migrations/` in order (for example `001` to `008`).

**Example (PowerShell + `psql`):**

```powershell
$env:DATABASE_URL="postgresql://rag_user:rag_password@localhost:5432/rag_database"
Get-ChildItem .\database\migrations\*.sql | Sort-Object Name | ForEach-Object {
  psql $env:DATABASE_URL -f $_.FullName
}
```

**Example (Docker + psql inside the Postgres container):**

```bash
# Copy/mount or exec manually in order; one simple approach is:
docker exec -i rag-postgres psql -U rag_user -d rag_database < database/migrations/001_create_users.sql
# ...repeat for each migration file in order
```

> Note: This repository includes SQL migration files but does not currently include a dedicated migration runner script in `package.json`.

### 6. Start the API server

```bash
# Development (watch mode)
npm run dev

# Or build + run
npm run build
npm run start
```

### 7. Start the document processing worker (separate terminal)

```bash
npm run worker:documents
```

The worker must be running to process uploaded documents asynchronously.

## Environment Variables

The app validates environment variables at startup (`src/config/env.ts`).

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `5000` | API server port |
| `NODE_ENV` | No | `development` | `development`, `production`, or `test` |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string |
| `GEMINI_API_KEY` | Yes | — | Google Gemini API key |
| `GEMINI_MODEL` | No | `gemini-3.8-flash` | Gemini model used for answer generation |
| `GEMINI_EMBEDDING_MODEL` | No | `gemini-embedding-001` | Gemini embedding model |
| `GEMINI_EMBEDDING_DIMENSIONS` | No | `768` | Embedding vector dimensions (must match DB schema/index setup) |
| `JWT_ACCESS_SECRET` | Yes | — | JWT signing secret (min 32 chars) |
| `CHUNK_SIZE_CHARS` | No | `2000` | Chunk size used during document chunking |
| `CHUNK_OVERLAP_CHARS` | No | `200` | Overlap between chunks (must be < chunk size) |
| `MIN_CHUNK_SIZE_CHARS` | No | `100` | Minimum chunk size threshold |
| `SEMANTIC_SEARCH_TOP_K` | No | `5` | Default number of chunks retrieved for RAG |
| `SEMANTIC_SEARCH_MAX_TOP_K` | No | `20` | Maximum allowed `topK` in RAG requests |
| `REDIS_HOST` | No | `127.0.0.1` | Redis host |
| `REDIS_PORT` | No | `6379` | Redis port |
| `REDIS_PASSWORD` | Yes | — | Redis password |

## API Documentation

Base URL (local): `http://localhost:5000`

### Health & Root

#### `GET /`
Returns a basic API status message.

#### `GET /health`
Returns service health and a timestamp.

### Authentication

#### `POST /api/v1/auth/register`
Registers a new user.

**Request body**
```json
{
  "name": "Ritesh Kakad",
  "email": "ritesh@example.com",
  "password": "StrongPassword123"
}
```

**Success response (`201`)**
```json
{
  "success": true,
  "message": "User registered successfully",
  "data": {
    "user": {
      "id": "uuid",
      "name": "Ritesh Kakad",
      "email": "ritesh@example.com",
      "role": "member",
      "created_at": "2026-01-01T00:00:00.000Z"
    }
  }
}
```

#### `POST /api/v1/auth/login`
Authenticates a user and returns a JWT access token.

**Request body**
```json
{
  "email": "ritesh@example.com",
  "password": "StrongPassword123"
}
```

**Success response (`200`)**
```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": {
      "id": "uuid",
      "name": "Ritesh Kakad",
      "email": "ritesh@example.com",
      "role": "member",
      "created_at": "2026-01-01T00:00:00.000Z"
    },
    "accessToken": "<jwt>",
    "tokenType": "Bearer",
    "expiresIn": 900
  }
}
```

#### `GET /api/v1/auth/me` (Protected)
Returns the authenticated user payload from the JWT.

**Headers**
```http
Authorization: Bearer <jwt>
```

#### `GET /api/v1/auth/admin` (Protected, Admin only)
Example role-restricted endpoint (`admin` role required).

### Documents

#### `POST /api/v1/documents/upload` (Protected)
Uploads a document for ingestion and background processing.

**Headers**
```http
Authorization: Bearer <jwt>
Content-Type: multipart/form-data
```

**Form field**
- `document` (required): `.pdf`, `.docx`, or `.txt` file (max 10 MB)

**Example (cURL)**
```bash
curl -X POST "http://localhost:5000/api/v1/documents/upload" \
  -H "Authorization: Bearer <jwt>" \
  -F "document=@./sample.pdf"
```

**Possible success responses (`202`)**

_New document queued for processing_
```json
{
  "success": true,
  "message": "Document uploaded and processing started",
  "data": {
    "document": {
      "id": "uuid",
      "user_id": "uuid",
      "original_filename": "sample.pdf",
      "stored_filename": "uuid",
      "mime_type": "application/pdf",
      "file_size": "123456",
      "status": "uploaded",
      "created_at": "2026-01-01T00:00:00.000Z",
      "content_hash": "sha256-hash"
    },
    "duplicate": false,
    "processing": true,
    "jobId": "1"
  }
}
```

_Duplicate content detected_
```json
{
  "success": true,
  "message": "Duplicate document content detected",
  "data": {
    "document": { "...": "uploaded document metadata" },
    "duplicate": true,
    "existingDocument": {
      "id": "uuid",
      "filename": "existing.pdf",
      "processingStatus": "completed"
    },
    "action": "existing_embeddings_reused",
    "copiedChunks": 12
  }
}
```

### RAG (Question Answering)

#### `POST /api/v1/rag/query` (Protected)
Runs semantic retrieval and generates a grounded answer from matching document chunks.

**Headers**
```http
Authorization: Bearer <jwt>
Content-Type: application/json
```

**Request body**
```json
{
  "query": "What does this document say about the onboarding process?",
  "topK": 5,
  "documentId": "optional-document-uuid"
}
```

- `query` (required): non-empty question
- `topK` (optional): integer from `1` to `SEMANTIC_SEARCH_MAX_TOP_K`
- `documentId` (optional): valid UUID to restrict search to one document

**Example (cURL)**
```bash
curl -X POST "http://localhost:5000/api/v1/rag/query" \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d "{\"query\":\"Summarize the key points from the uploaded policy.\",\"topK\":5}"
```

**Success response (`200`)**
```json
{
  "success": true,
  "message": "RAG response generated successfully",
  "data": {
    "answer": "The document states ... [1]",
    "sources": [
      {
        "chunkId": "uuid",
        "documentId": "uuid",
        "chunkIndex": 0,
        "text": "Retrieved chunk text...",
        "distance": 0.1234,
        "citationNumber": 1
      }
    ]
  }
}
```

**No relevant context found**
```json
{
  "success": true,
  "message": "RAG response generated successfully",
  "data": {
    "answer": "I couldn't find relevant information in the available documents to answer your question.",
    "sources": []
  }
}
```

## API Testing with Postman

You can test the API manually with Postman (or a similar REST client).

### 1. Create a Postman environment
- Create an environment (e.g., `RAG Local`) with:
  - `baseUrl` = `http://localhost:5000`
  - `token` = *(leave empty initially)*

### 2. Verify the server is running
- **Method:** `GET`
- **URL:** `{{baseUrl}}/health`
- Expected: `200 OK` with a JSON health response.

### 3. Register and log in
- **Register:** `POST {{baseUrl}}/api/v1/auth/register`
  - Body (raw JSON):
    ```json
    {
      "name": "Test User",
      "email": "test@example.com",
      "password": "StrongPassword123"
    }
    ```
- **Login:** `POST {{baseUrl}}/api/v1/auth/login`
  - Body (raw JSON):
    ```json
    {
      "email": "test@example.com",
      "password": "StrongPassword123"
    }
    ```
- Copy `data.accessToken` from the login response into your Postman environment `token` variable.

### 4. Test protected endpoints
For protected routes, set the Authorization header:
- **Type:** Bearer Token
- **Token:** `{{token}}`

Recommended checks:
- `GET {{baseUrl}}/api/v1/auth/me` (should return authenticated user details)
- `GET {{baseUrl}}/api/v1/auth/admin` (requires an admin-role user)

### 5. Upload a document (multipart/form-data)
- **Method:** `POST`
- **URL:** `{{baseUrl}}/api/v1/documents/upload`
- **Authorization:** Bearer `{{token}}`
- **Body:** `form-data`
  - Key: `document` (type: **File**)
  - Value: select a `.pdf`, `.docx`, or `.txt` file
- Expected: `202 Accepted` with upload/processing metadata (or duplicate-handling metadata).

> Make sure the worker is running (`npm run worker:documents`) so queued documents are processed.

### 6. Query the RAG endpoint
- **Method:** `POST`
- **URL:** `{{baseUrl}}/api/v1/rag/query`
- **Authorization:** Bearer `{{token}}`
- **Body** (raw JSON):
  ```json
  {
    "query": "What is this document about?",
    "topK": 5
  }
  ```
- Optional: add `"documentId": "<document-uuid>"` to limit search to one document.

## Testing

This repository currently includes script-based test/check utilities (run with `tsx`) for core pipeline components.

### Useful commands

```bash
# Type checking
npm run typecheck

# Build
npm run build

# Database connectivity check
npm run db:test

# Redis connectivity check
npm run test:redis
```

### Component / pipeline test scripts

```bash
npm run test:text-cleaner
npm run test:extraction
npm run test:chunking
npm run test:embedding
npm run test:document-embedding
npm run test:vector-utils
npm run test:document-storage
npm run test:semantic-search
npm run test:query-embedding
npm run test:rag-prompt
npm run test:rag-generation
npm run test:rag-citation
npm run test:rag-pipeline
```

### Queue/reliability-focused scripts

```bash
npm run test:document-queue
npm run test:document-repository
npm run test:document-deduplication
npm run test:bullmq-deduplication
npm run test:document-processing-lease
npm run test:bullmq-retry
npm run test:bullmq-max-retry
npm run test:final-failure-handling
npm run test:bullmq-recovery
npm run test:redis-recovery

# Combined reliability suite
npm run test:queue-reliability
```

> Some scripts depend on local infrastructure/services and valid environment configuration (PostgreSQL, Redis, Gemini API key). Review the corresponding files in `src/scripts/` before running them in your environment.

## Operational Notes

- The API server and document worker run as separate processes (`npm run dev` and `npm run worker:documents`).
- Uploaded files are stored under `storage/uploads/`.
- The database schema uses `pgvector` and an HNSW cosine index for embedding search.
- The implementation includes duplicate detection and chunk reuse to avoid unnecessary re-embedding for identical content.

## License

No license file is currently included in this repository. The `package.json` contains an `ISC` license field, but you should add a dedicated `LICENSE` file if you want to make licensing explicit.
