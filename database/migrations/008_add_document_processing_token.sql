-- Add a unique token to identify each document processing attempt.
ALTER TABLE documents
ADD COLUMN IF NOT EXISTS processing_token UUID;

-- Ensure tokens are unique when they are assigned.
CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_processing_token
ON documents (processing_token)
WHERE processing_token IS NOT NULL;