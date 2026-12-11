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
  updateDocumentProcessingStatus,
  claimDocumentForProcessing,
  copyChunksToPendingDuplicates,
  markPendingDuplicatesAsFailed,
} from "../documents/document.repository.js";

import { extractDocumentText } from "../documents/extraction/document-extraction.service.js";

import { chunkDocumentText } from "../documents/chunking/chunking.service.js";

import { embedDocumentChunks } from "../embeddings/document-embedding.service.js";

import { storeEmbeddedChunks } from "../embeddings/document-chunk-batch-storage.service.js";

// Create a worker that listens to the document processing queue.
export const documentProcessingWorker =
  new Worker<DocumentProcessingJobData>(
    DOCUMENT_PROCESSING_QUEUE,

    // This function executes whenever a new job is received.
    async (job) => {
      const { documentId, userId } = job.data;
    
      try {

        // Atomically claim the document.
        const claimed = await claimDocumentForProcessing(documentId);

        // Stop if another worker already claimed or completed it.
        if (!claimed) {
          logger.info(
            {
              jobId: job.id,
              documentId,
            },
            "Document could not be claimed. Skipping job.",
          );

          return {
            status: "skipped",
            documentId,
          };
        }

        logger.info(
          {
            jobId: job.id,
            documentId,
            userId,
          },
          "Document successfully claimed for processing",
        );


        // Step 1: Retrieve document metadata.
        const document = await getDocumentById(documentId);

        // Stop if the document does not exist.
        if (!document) {
          throw new Error(
            `Document not found in database: ${documentId}`,
          );
        }

        // Step 2: Prevent unnecessary reprocessing.
        if (document.processing_status === "completed") {
          logger.info(
            {
              jobId: job.id,
              documentId,
            },
            "Document is already completed. Skipping processing.",
          );

          return {
            status: "already_completed",
            documentId,
          };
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

        // Step 6: Generate embeddings for all document chunks.
        const embeddedChunks = await embedDocumentChunks(
          chunks,
          document.original_filename,
        );

        // Step 7: Validate embedding results.
        if (embeddedChunks.length !== chunks.length) {
          throw new Error(
            `Embedding count mismatch for document: ${document.id}`,
          );
        }

        // Verify that all generated embeddings have the expected dimensions.
        for (const embeddedChunk of embeddedChunks) {
          if (
            embeddedChunk.embedding.length !==
            embeddedChunk.embeddingDimensions
          ) {
            throw new Error(
              `Invalid embedding dimensions for chunk ${embeddedChunk.chunkIndex}`,
            );
          }
        }

        // Step 8: Log embedding details.
        logger.info(
          {
            jobId: job.id,
            documentId: document.id,
            totalChunks: chunks.length,
            totalEmbeddings: embeddedChunks.length,
            embeddingModel: embeddedChunks[0]?.embeddingModel,
            embeddingDimensions: embeddedChunks[0]?.embeddingDimensions,
          },
          "Document embeddings generated successfully",
        );


        // Step 9: Store embedded chunks in PostgreSQL.
        const storedChunks = await storeEmbeddedChunks(embeddedChunks);

        // Step 10: Verify storage result.
        if (storedChunks.length !== embeddedChunks.length) {
          throw new Error(
            `Stored chunk count mismatch for document: ${document.id}`,
          );
        }

        // Step 11: Log storage details.
        logger.info(
          {
            jobId: job.id,
            documentId: document.id,
            totalChunks: chunks.length,
            embeddedChunks: embeddedChunks.length,
            storedChunks: storedChunks.length,
          },
          "Document chunks and embeddings stored successfully",
        );

        // Mark document as completed after successful vector storage.
        await updateDocumentProcessingStatus(
          document.id,
          "completed",
        );

        // Step 12: Reuse existing chunks for duplicates
        // uploaded while this document was being processed.
        try {
          const processedDuplicates =
            await copyChunksToPendingDuplicates(document.id);

          if (processedDuplicates > 0) {
            logger.info(
              {
                documentId: document.id,
                processedDuplicates,
              },
              "Pending duplicate documents processed successfully",
            );
          } else {
            logger.info(
              {
                documentId: document.id,
              },
              "No pending duplicate documents found",
            );
          }
        } catch (error: unknown) {
          // Do not fail the original document because duplicate copying failed.
          // The original document is already completed.
          logger.error(
            {
              documentId: document.id,
              err: error,
            },
            "Failed to process pending duplicate documents",
          );
        }

        logger.info(
          {
            jobId: job.id,
            documentId: document.id,
          },
          "Document processing status updated to completed",
        );

        // Step 12: Return the completed processing summary.
        return {
          status: "stored",
          documentId: document.id,
          documentType: extractionResult.documentType,
          characterCount: extractionResult.text.length,
          chunkCount: chunks.length,
          embeddingCount: embeddedChunks.length,
          storedChunkCount: storedChunks.length,
          embeddingModel: embeddedChunks[0]?.embeddingModel,
          embeddingDimensions: embeddedChunks[0]?.embeddingDimensions,
        };
      }
      catch (error: unknown) {
        const errorMessage =
          error instanceof Error
            ? error.message
            : "Unknown document processing error";

        logger.error(
          {
            jobId: job.id,
            documentId,
            err: error,
          },
          "Document processing failed",
        );

        try {
          await updateDocumentProcessingStatus(
            documentId,
            "failed",
            errorMessage,
          );
        } catch (statusError: unknown) {
          logger.error(
            {
              documentId,
              err: statusError,
            },
            "Failed to update document processing status",
          );
        }

        // Important: rethrow the error so BullMQ can retry the job.
        throw error;
      }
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

  // Ignore events without job information.
  if (!job) {
    return;
  }

  // Get the maximum number of attempts configured for this job.
  const maxAttempts = job.opts.attempts ?? 1;

  // BullMQ emits the failed event after every failed attempt.
  // Only handle duplicates after the final attempt.
  if (job.attemptsMade < maxAttempts) {
    return;
  }

  const errorMessage =
    error.message || "Document processing failed";

  // Mark pending duplicates as failed.
  void markPendingDuplicatesAsFailed(
    job.data.documentId,
    errorMessage,
  )
    .then((updatedCount) => {
      logger.info(
        {
          documentId: job.data.documentId,
          updatedDuplicates: updatedCount,
        },
        "Pending duplicate documents marked as failed after final processing attempt",
      );
    })
    .catch((statusError) => {
      logger.error(
        {
          documentId: job.data.documentId,
          err: statusError,
        },
        "Failed to mark pending duplicate documents as failed",
      );
    });
});

// Log worker errors.
documentProcessingWorker.on("error", (error: Error) => {
  logger.error(
    { err: error },
    "Document processing worker error",
  );
});