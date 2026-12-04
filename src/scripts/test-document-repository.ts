import pool from "../config/database.js";
import logger from "../utils/logger.js";
import { getDocumentById } from "../modules/documents/document.repository.js";

async function testDocumentRepository(): Promise<void> {
  try {
    logger.info("Testing document repository...");

    // Replace this with an existing document ID.
    const documentId = process.argv[2];

    if (!documentId) {
      throw new Error(
        "Please provide a document ID as a command-line argument.",
      );
    }

    // Fetch document metadata.
    const document = await getDocumentById(documentId);

    if (!document) {
      throw new Error("Document was not found in the database.");
    }

    logger.info(
      {
        id: document.id,
        originalFilename: document.original_filename,
        storedFilename: document.stored_filename,
        mimeType: document.mime_type,
      },
      "Document retrieved successfully",
    );

    logger.info("Document repository test passed");
  } catch (error) {
    logger.error(
      { err: error },
      "Document repository test failed",
    );

    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

await testDocumentRepository();