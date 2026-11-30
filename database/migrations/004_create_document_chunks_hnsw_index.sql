-- Step 10.6: Create HNSW index for cosine similarity search.
-- This index helps PostgreSQL find similar embedding vectors efficiently.

CREATE INDEX IF NOT EXISTS document_chunks_embedding_hnsw_idx
ON document_chunks
USING hnsw (embedding vector_cosine_ops)
WITH (
    m = 16,
    ef_construction = 64
);