-- Add timestamp to track when document processing started.
ALTER TABLE documents
ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ;

-- Index processing documents for efficient stale-job detection.
CREATE INDEX IF NOT EXISTS idx_documents_processing_started_at
ON documents (processing_started_at)
WHERE processing_status = 'processing';