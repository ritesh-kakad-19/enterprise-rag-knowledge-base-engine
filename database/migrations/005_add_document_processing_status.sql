-- Add processing status to documents.
ALTER TABLE documents
ADD COLUMN IF NOT EXISTS processing_status VARCHAR(20)
NOT NULL DEFAULT 'pending';

-- Store the processing error, if any.
ALTER TABLE documents
ADD COLUMN IF NOT EXISTS processing_error TEXT;

-- Store when document processing completes.
ALTER TABLE documents
ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;

-- Ensure only supported statuses are stored.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'documents_processing_status_check'
    ) THEN
        ALTER TABLE documents
        ADD CONSTRAINT documents_processing_status_check
        CHECK (
            processing_status IN (
                'pending',
                'processing',
                'completed',
                'failed'
            )
        );
    END IF;
END $$;

-- Index for filtering documents by processing status.
CREATE INDEX IF NOT EXISTS documents_processing_status_idx
ON documents(processing_status);