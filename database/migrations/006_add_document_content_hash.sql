-- Add SHA-256 content hash to identify identical documents.
ALTER TABLE documents
ADD COLUMN IF NOT EXISTS content_hash CHAR(64);

-- Index for finding documents with identical content
-- belonging to the same user.
CREATE INDEX IF NOT EXISTS idx_documents_user_content_hash
ON documents(user_id, content_hash);