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