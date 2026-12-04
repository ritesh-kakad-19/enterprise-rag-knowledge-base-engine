import { Worker } from "bullmq";

import redisConnection from "../../config/redis.js";
import logger  from "../../utils/logger.js";

import {
  DOCUMENT_PROCESSING_QUEUE,
} from "./document-processing.queue.js";

import type {
  DocumentProcessingJobData,
} from "./queue.types.js";

import {
  getDocumentById,
} from "../documents/document.repository.js";

import { extractDocumentText } from "../documents/extraction/document-extraction.service.js";

import { chunkDocumentText } from "../documents/chunking/chunking.service.js";

// Create a worker that listens to the document processing queue.
export const documentProcessingWorker =
  new Worker<DocumentProcessingJobData>(
    DOCUMENT_PROCESSING_QUEUE,

    // This function executes whenever a new job is received.
    async (job) => {
      const { documentId, userId } = job.data;
      logger.info(
        {
          jobId: job.id,
          documentId,
          userId,
        },
        "Processing document job",
      );

      // Step 1: Retrieve document metadata from PostgreSQL.
      const document = await getDocumentById(documentId);

      // Stop processing if the document does not exist.
      if (!document) {
        throw new Error(
          `Document not found in database: ${documentId}`,
        );
      }

      logger.info(
        {
          jobId: job.id,
          documentId: document.id,
          originalFilename: document.original_filename,
          storedFilename: document.stored_filename,
          mimeType: document.mime_type,
        },
        "Document metadata retrieved successfully",
      );

      // Step 2: Prepare input for the existing extraction service.
      const extractionInput = {
        documentId: document.id,
        originalFilename: document.original_filename,
        storedFilename: document.stored_filename,
        mimeType: document.mime_type,
      };

      // Step 3: Extract and clean document text.
      const extractionResult = await extractDocumentText(extractionInput);


      // Step 4: Split extracted text into smaller chunks.
      const chunks = chunkDocumentText(
        extractionResult.text,
        document.id,
      );

      // Step 5: Validate the chunking result.
      if (chunks.length === 0) {
        throw new Error(
          `No chunks generated for document: ${document.id}`,
        );
      }

      // Step 6: Log chunking details.
      logger.info(
        {
          jobId: job.id,
          documentId: document.id,
          totalChunks: chunks.length,
          chunkSize: chunks.map((chunk) => chunk.characterCount),
          firstChunkPreview: chunks[0]?.text.slice(0, 100),
        },
        "Document chunking completed successfully",
      );

      // Step 7: Return the processing result.
      return {
        status: "chunked",
        documentId: document.id,
        documentType: extractionResult.documentType,
        characterCount: extractionResult.text.length,
        pageCount: extractionResult.pageCount,
        chunkCount: chunks.length,
      };
    },

    {
      connection: redisConnection,
      // Process one document at a time for now.
      concurrency: 1,
    },
  );

// Log when the worker is ready.
void documentProcessingWorker.waitUntilReady()
.then(() => {
  logger.info("Document processing worker is ready");
})
.catch((error: unknown) => {
  logger.error(
    { err: error },
    "Failed to initialize document processing worker",
  );
});

// Log successful job completion.
documentProcessingWorker.on("completed", (job, result) => {
  logger.info(
    {
      jobId: job.id,
      result,
    },
    "Document processing job completed",
  );
});

// Log job failures.
documentProcessingWorker.on("failed", (job, error) => {
  logger.error(
    {
      jobId: job?.id,
      err: error,
    },
    "Document processing job failed",
  );
});

// Log worker errors.
documentProcessingWorker.on("error", (error: Error) => {
  logger.error(
    { err: error },
    "Document processing worker error",
  );
});