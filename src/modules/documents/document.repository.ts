import pool from "../../config/database.js";

// Represents document metadata stored in PostgreSQL.
export interface DocumentRecord {
  id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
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