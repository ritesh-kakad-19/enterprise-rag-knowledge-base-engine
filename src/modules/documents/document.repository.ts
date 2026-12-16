import pool from "../../config/database.js";

// Represents document metadata stored in PostgreSQL.
export interface DocumentRecord {
  id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  processing_status: DocumentProcessingStatus;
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
        mime_type,
        processing_status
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
 * Marks a document as completed only if the worker
 * still owns the current processing lease.
 *
 * @param documentId - Document UUID.
 * @param processingToken - Token returned when claiming the document.
 * @returns true if the document was successfully completed.
 */
export async function completeDocumentProcessing(
  documentId: string,
  processingToken: string,
): Promise<boolean> {
  const result = await pool.query(
    `
      UPDATE documents
      SET
        processing_status = 'completed',
        processing_error = NULL,
        processed_at = NOW(),
        processing_started_at = NULL,
        processing_token = NULL
      WHERE id = $1
        AND processing_status = 'processing'
        AND processing_token = $2
        AND processing_started_at > NOW() - INTERVAL '10 minutes'
      RETURNING id
    `,
    [documentId, processingToken],
  );

  return result.rowCount === 1;
}



/**
 * Marks a document as failed only if the worker
 * still owns the current processing lease.
 *
 * @param documentId - Document UUID.
 * @param processingToken - Token returned when claiming the document.
 * @param errorMessage - Reason why document processing failed.
 * @returns true if the document was successfully marked as failed.
 */
export async function failDocumentProcessing(
  documentId: string,
  processingToken: string,
  errorMessage: string,
): Promise<boolean> {
  const result = await pool.query(
    `
      UPDATE documents
      SET
        processing_status = 'failed',
        processing_error = $3,
        processed_at = NULL,
        processing_started_at = NULL,
        processing_token = NULL
      WHERE id = $1
        AND processing_status = 'processing'
        AND processing_token = $2
        AND processing_started_at > NOW() - INTERVAL '10 minutes'
      RETURNING id
    `,
    [documentId, processingToken, errorMessage.slice(0, 2000)],
  );

  return result.rowCount === 1;
}


/**
 * Atomically claims a document for processing.
 *
 * Only documents with pending or failed status can be claimed.
 * PostgreSQL ensures that only one worker can successfully
 * update the same document at a time.
 *
 * @param documentId - Document UUID.
 * @returns true if the document was successfully claimed.
 */
export async function claimDocumentForProcessing(
  documentId: string,
): Promise<string | null> {
  const result = await pool.query(
    `
      UPDATE documents
      SET
        processing_status = 'processing',
        processing_error = NULL,
        processed_at = NULL,
        processing_started_at = NOW(),
        processing_token = gen_random_uuid()
      WHERE id = $1
        AND (
          processing_status IN ('pending', 'failed')
          OR (
            processing_status = 'processing'
            AND (
              processing_started_at IS NULL
              OR processing_started_at <= NOW() - INTERVAL '10 minutes'
            )
          )
        )
      RETURNING processing_token
    `,
    [documentId],
  );

  return result.rows[0]?.processing_token ?? null;
}




/**
 * Renews the processing lease for a document.
 *
 * Only the worker holding the current processing token
 * can renew the lease.
 *
 * @param documentId - Document UUID.
 * @param processingToken - Token returned when claiming the document.
 * @returns true if the lease was renewed, otherwise false.
 */
export async function renewDocumentProcessingLease(
  documentId: string,
  processingToken: string,
): Promise<boolean> {
  const result = await pool.query(
    `
      UPDATE documents
      SET processing_started_at = NOW()
      WHERE id = $1
        AND processing_status = 'processing'
        AND processing_token = $2
        AND processing_started_at > NOW() - INTERVAL '10 minutes'
      RETURNING id
    `,
    [documentId, processingToken],
  );

  return result.rowCount === 1;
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





/**
 * Copies existing chunks and embeddings from a completed document
 * to its duplicate document.
 *
 * Important:
 * - Does NOT generate new embeddings.
 * - Does NOT call Gemini.
 * - Copies vectors directly inside PostgreSQL.
 * - Updates the target document status in the same transaction.
 *
 * @param sourceDocumentId - ID of the already processed document.
 * @param targetDocumentId - ID of the duplicate document.
 * @returns Number of chunks copied.
 */
export async function copyDocumentChunks(
  sourceDocumentId: string,
  targetDocumentId: string,
): Promise<number> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lock both document records to prevent concurrent modifications.
    const documentsResult = await client.query<{
      id: string;
      user_id: string;
      content_hash: string;
      processing_status: DocumentProcessingStatus;
    }>(
      `
        SELECT
          id,
          user_id,
          BTRIM(content_hash) AS content_hash,
          processing_status
        FROM documents
        WHERE id = ANY($1::UUID[])
        ORDER BY id
        FOR UPDATE
      `,
      [[sourceDocumentId, targetDocumentId]],
    );

    const sourceDocument = documentsResult.rows.find(
      (document) => document.id === sourceDocumentId,
    );

    const targetDocument = documentsResult.rows.find(
      (document) => document.id === targetDocumentId,
    );

    // Ensure both documents exist.
    if (!sourceDocument || !targetDocument) {
      throw new Error("Source or target document was not found.");
    }

    // Prevent copying documents belonging to different users.
    if (
      sourceDocument.user_id !== targetDocument.user_id ||
      sourceDocument.content_hash !== targetDocument.content_hash
    ) {
      throw new Error(
        "Cannot copy chunks: documents do not belong to the same user or have different content.",
      );
    }

    // Only completed documents can be used as a source.
    if (sourceDocument.processing_status !== "completed") {
      throw new Error("Source document is not completed.");
    }

    // Only pending duplicate documents can receive copied chunks.
    if (targetDocument.processing_status !== "pending") {
      throw new Error(
        `Target document must be pending. Current status: ${targetDocument.processing_status}`,
      );
    }

    // Count chunks belonging to the original document.
    const sourceCountResult = await client.query<{ total: string }>(
      `
        SELECT COUNT(*) AS total
        FROM document_chunks
        WHERE document_id = $1
      `,
      [sourceDocumentId],
    );

    const sourceChunkCount = Number(sourceCountResult.rows[0]?.total ?? 0);

    if (sourceChunkCount === 0) {
      throw new Error("Source document has no chunks to copy.");
    }

    // Ensure the duplicate does not already contain chunks.
    const targetCountResult = await client.query<{ total: string }>(
      `
        SELECT COUNT(*) AS total
        FROM document_chunks
        WHERE document_id = $1
      `,
      [targetDocumentId],
    );

    const targetChunkCount = Number(targetCountResult.rows[0]?.total ?? 0);

    if (targetChunkCount > 0) {
      throw new Error(
        "Target document already contains chunks. Copy operation cancelled.",
      );
    }

    // Copy chunks and their existing embeddings.
    // PostgreSQL generates new IDs for the copied rows.
    const copyResult = await client.query(
      `
        INSERT INTO document_chunks (
          document_id,
          chunk_index,
          chunk_text,
          embedding,
          embedding_model,
          embedding_dimensions,
          character_count,
          start_char,
          end_char
        )
        SELECT
          $1,
          chunk_index,
          chunk_text,
          embedding,
          embedding_model,
          embedding_dimensions,
          character_count,
          start_char,
          end_char
        FROM document_chunks
        WHERE document_id = $2
        ORDER BY chunk_index
      `,
      [targetDocumentId, sourceDocumentId],
    );

    // Verify that every source chunk was copied.
    if (copyResult.rowCount !== sourceChunkCount) {
      throw new Error(
        `Chunk copy mismatch. Expected ${sourceChunkCount}, copied ${copyResult.rowCount}.`,
      );
    }

    // Mark the duplicate as completed in the same transaction.
    await client.query(
      `
        UPDATE documents
        SET
          processing_status = 'completed',
          processing_error = NULL,
          processed_at = NOW()
        WHERE id = $1
      `,
      [targetDocumentId],
    );

    await client.query("COMMIT");

    return copyResult.rowCount;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}


/**
 * Copies chunks and embeddings from a completed document
 * to all its pending duplicate documents.
 *
 * This handles duplicates uploaded while the original
 * document was being processed.
 *
 * @param sourceDocumentId - ID of the completed original document.
 * @returns Number of duplicate documents updated.
 */
export async function copyChunksToPendingDuplicates(
  sourceDocumentId: string,
): Promise<number> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Step 1: Lock and retrieve the original document.
    const sourceResult = await client.query<{
      id: string;
      user_id: string;
      content_hash: string;
      processing_status: DocumentProcessingStatus;
    }>(
      `
        SELECT
          id,
          user_id,
          BTRIM(content_hash) AS content_hash,
          processing_status
        FROM documents
        WHERE id = $1
        FOR UPDATE
      `,
      [sourceDocumentId],
    );

    const sourceDocument = sourceResult.rows[0];

    if (!sourceDocument) {
      throw new Error("Source document was not found.");
    }

    if (sourceDocument.processing_status !== "completed") {
      throw new Error("Source document is not completed.");
    }

    // Step 2: Find all pending duplicates belonging to the same user.
    const duplicatesResult = await client.query<{
      id: string;
    }>(
      `
        SELECT id
        FROM documents
        WHERE user_id = $1
          AND BTRIM(content_hash) = $2
          AND id <> $3
          AND processing_status = 'pending'
        ORDER BY created_at
        FOR UPDATE
      `,
      [
        sourceDocument.user_id,
        sourceDocument.content_hash,
        sourceDocument.id,
      ],
    );

    if (duplicatesResult.rows.length === 0) {
      await client.query("COMMIT");
      return 0;
    }

    // Step 3: Count original chunks.
    const sourceCountResult = await client.query<{
      total: string;
    }>(
      `
        SELECT COUNT(*) AS total
        FROM document_chunks
        WHERE document_id = $1
      `,
      [sourceDocumentId],
    );

    const sourceChunkCount = Number(
      sourceCountResult.rows[0]?.total ?? 0,
    );

    if (sourceChunkCount === 0) {
      throw new Error("Source document has no chunks.");
    }

    let processedDuplicates = 0;

    // Step 4: Copy chunks to each pending duplicate.
    for (const duplicate of duplicatesResult.rows) {

      // Ensure the duplicate does not already contain chunks.
      const targetCountResult = await client.query<{
        total: string;
      }>(
        `
          SELECT COUNT(*) AS total
          FROM document_chunks
          WHERE document_id = $1
        `,
        [duplicate.id],
      );

      const targetChunkCount = Number(
        targetCountResult.rows[0]?.total ?? 0,
      );

      if (targetChunkCount > 0) {
        throw new Error(
          `Duplicate document ${duplicate.id} already contains chunks.`,
        );
      }

      // Copy original chunks and existing embeddings.
      const copyResult = await client.query(
        `
          INSERT INTO document_chunks (
            document_id,
            chunk_index,
            chunk_text,
            embedding,
            embedding_model,
            embedding_dimensions,
            character_count,
            start_char,
            end_char
          )
          SELECT
            $1,
            chunk_index,
            chunk_text,
            embedding,
            embedding_model,
            embedding_dimensions,
            character_count,
            start_char,
            end_char
          FROM document_chunks
          WHERE document_id = $2
          ORDER BY chunk_index
        `,
        [duplicate.id, sourceDocumentId],
      );

      // Verify that every chunk was copied.
      if (copyResult.rowCount !== sourceChunkCount) {
        throw new Error(
          `Chunk copy mismatch for duplicate ${duplicate.id}.`,
        );
      }

      // Mark duplicate as completed.
      await client.query(
        `
          UPDATE documents
          SET
            processing_status = 'completed',
            processing_error = NULL,
            processed_at = NOW()
          WHERE id = $1
        `,
        [duplicate.id],
      );

      processedDuplicates++;
    }

    // Step 5: Commit all duplicate updates.
    await client.query("COMMIT");

    return processedDuplicates;

  } catch (error) {
    await client.query("ROLLBACK");
    throw error;

  } finally {
    client.release();
  }
}



/**
 * Marks pending duplicate documents as failed when their
 * original document permanently fails processing.
 *
 * This function should only be called after BullMQ exhausts
 * all retry attempts for the original document.
 */
export async function markPendingDuplicatesAsFailed(
  sourceDocumentId: string,
  errorMessage: string,
): Promise<number> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Retrieve the original document.
    const sourceResult = await client.query<{
      id: string;
      user_id: string;
      content_hash: string;
      processing_status: DocumentProcessingStatus;
    }>(
      `
      SELECT
        id,
        user_id,
        BTRIM(content_hash) AS content_hash,
        processing_status
      FROM documents
      WHERE id = $1
      FOR UPDATE
      `,
      [sourceDocumentId],
    );

    const sourceDocument = sourceResult.rows[0];

    if (!sourceDocument) {
      throw new Error("Source document not found");
    }

    // Only handle documents that permanently failed.
    if (sourceDocument.processing_status !== "failed") {
      throw new Error(
        "Cannot fail duplicates because source document is not failed",
      );
    }

    if (!sourceDocument.content_hash) {
      throw new Error("Source document content hash is missing");
    }

    // Mark all pending duplicates belonging to the same user
    // and having identical content as failed.
    const updateResult = await client.query(
      `
      UPDATE documents
      SET
        processing_status = 'failed',
        processing_error = $1,
        processed_at = NULL,
        processing_started_at = NULL,
        processing_token = NULL
      WHERE
        user_id = $2
        AND BTRIM(content_hash) = $3
        AND id <> $4
        AND processing_status = 'pending'
      RETURNING id
      `,
      [
        `Original document processing failed: ${errorMessage}`,
        sourceDocument.user_id,
        sourceDocument.content_hash,
        sourceDocument.id,
      ],
    );

    await client.query("COMMIT");

    return updateResult.rowCount ?? 0;

  } catch (error: unknown) {
    await client.query("ROLLBACK");
    throw error;
    
  } finally {
    client.release();
  }
}



