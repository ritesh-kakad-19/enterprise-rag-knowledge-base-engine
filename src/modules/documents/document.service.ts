import { unlink } from "node:fs/promises";

import pool from "../../config/database.js";
import { ApiError } from "../../utils/ApiError.js";
import logger from "../../utils/logger.js";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

// Defines the structure of a document record returned by PostgreSQL.
export interface DocumentRecord {
  id: string;
  user_id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size: string;
  status: "uploaded" | "processing" | "processed" | "failed";
  created_at: Date;
  content_hash: string;
}

// Removes the uploaded file if saving its metadata fails.
// This prevents orphan files from accumulating in storage.
const cleanupUploadedFile = async (filePath: string): Promise<void> => {
  try {
    await unlink(filePath);
  } catch (error) {
    const fsError = error as NodeJS.ErrnoException;

    // Ignore the error if the file has already been removed.
    if (fsError.code !== "ENOENT") {
      logger.error(
        { err: error, filePath },
        "Failed to clean up uploaded file"
      );
    }
  }
};

/**
 * Generates a SHA-256 hash from the uploaded file.
 *
 * A file with identical content will always produce
 * the same hash, regardless of its filename.
 */
const generateFileHash = (filePath: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);

    stream.on("data", (chunk: Buffer) => {
      hash.update(chunk);
    });

    stream.on("error", reject);

    stream.on("end", () => {
      resolve(hash.digest("hex"));
    });
  });
};

// Saves document metadata in PostgreSQL.
export const saveDocumentMetadata = async (
  file: Express.Multer.File,
  userId: string
): Promise<DocumentRecord> => {
  try {

    const contentHash = await generateFileHash(file.path);

    const result = await pool.query<DocumentRecord>(
      `
      INSERT INTO documents (
        user_id,
        original_filename,
        stored_filename,
        mime_type,
        file_size,
        content_hash
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING
        id,
        user_id,
        original_filename,
        stored_filename,
        mime_type,
        file_size::text AS file_size,
        status,
        created_at,
        BTRIM(content_hash) AS content_hash
      `,
      [
        userId,
        file.originalname,
        file.filename,
        file.mimetype,
        file.size,
        contentHash,
      ]
    );

    // Ensure that PostgreSQL returned the inserted document.
    const document = result.rows[0];

    if (!document) {
      throw new Error("Document metadata was not returned after insertion");
    }

    return document;
  } catch (error) {
    // If the database operation fails, remove the uploaded file.
    await cleanupUploadedFile(file.path);

    throw error;
  }
};
