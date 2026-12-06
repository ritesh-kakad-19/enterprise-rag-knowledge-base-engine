import pool from "../../config/database.js";

// Represents document metadata stored in PostgreSQL.
export interface DocumentRecord {
  id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
}

// Represents an existing document with matching content.
export interface ExistingDocumentRecord {
  id: string;
  user_id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  processing_status: DocumentProcessingStatus;
  content_hash: string;
}

/**
 * Fetch document metadata using its ID.
 *
 * Returns null when the document does not exist.
 */
export async function getDocumentById(
  documentId: string,
): Promise<DocumentRecord | null> {
  const result = await pool.query<DocumentRecord>(
    `
      SELECT
        id,
        original_filename,
        stored_filename,
        mime_type
      FROM documents
      WHERE id = $1
      LIMIT 1
    `,
    [documentId],
  );

  return result.rows[0] ?? null;
}

// Supported document processing statuses.
export type DocumentProcessingStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

/**
 * Updates the processing status of a document.
 *
 * @param documentId - Document UUID.
 * @param status - New processing status.
 * @param errorMessage - Optional processing error.
 */

export async function updateDocumentProcessingStatus(
  documentId: string,
  status: DocumentProcessingStatus,
  errorMessage?: string,
): Promise<void> {
  const processingError =
    status === "failed"
      ? errorMessage?.slice(0, 2000) ?? "Unknown processing error"
      : null;

  const result = await pool.query(
    `
    UPDATE documents
    SET
      processing_status = $2::VARCHAR,
      processing_error = $3,
      processed_at = CASE
        WHEN $2::VARCHAR = 'completed' THEN NOW()
        ELSE NULL
      END
    WHERE id = $1
  `,
    [documentId, status, processingError],
  );

  if (result.rowCount === 0) {
    throw new Error(
      `Document not found while updating status: ${documentId}`,
    );
  }
}


/**
 * Finds an existing document uploaded by the same user
 * with identical content.
 *
 * Documents are considered identical when their SHA-256
 * content hashes match.
 *
 * @param userId - ID of the user who uploaded the document.
 * @param contentHash - SHA-256 hash of the uploaded file.
 * @param excludeDocumentId - Optional ID to exclude from the search.
 *
 * @returns Existing document metadata or null if no duplicate exists.
 */
export async function findExistingDocumentByContentHash(
  userId: string,
  contentHash: string,
  excludeDocumentId?: string,
): Promise<ExistingDocumentRecord | null> {
  const result = await pool.query<ExistingDocumentRecord>(
    `
      SELECT
        id,
        user_id,
        original_filename,
        stored_filename,
        mime_type,
        processing_status,
        BTRIM(content_hash) AS content_hash
      FROM documents
      WHERE user_id = $1
        AND content_hash = $2
        AND ($3::UUID IS NULL OR id <> $3::UUID)
      ORDER BY created_at ASC
      LIMIT 1
    `,
    [userId, contentHash, excludeDocumentId ?? null],
  );

  return result.rows[0] ?? null;
}