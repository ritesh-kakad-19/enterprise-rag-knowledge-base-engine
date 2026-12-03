import { Worker } from "bullmq";

import redisConnection from "../../config/redis.js";
import logger  from "../../utils/logger.js";

import {
  DOCUMENT_PROCESSING_QUEUE,
} from "./document-processing.queue.js";

import type {
  DocumentProcessingJobData,
} from "./queue.types.js";

// Create a worker that listens to the document processing queue.
export const documentProcessingWorker =
  new Worker<DocumentProcessingJobData>(
    DOCUMENT_PROCESSING_QUEUE,

    // This function executes whenever a new job is received.
    async (job) => {
      logger.info(
        {
          jobId: job.id,
          documentId: job.data.documentId,
          userId: job.data.userId,
        },
        "Processing document job",
      );

      // Temporary processing logic for Step 12.4.
      // The actual document pipeline will be connected in the next step.
      return {
        status: "received",
        documentId: job.data.documentId,
      };
    },

    {
      connection: redisConnection,

      // Process one document at a time for now.
      concurrency: 1,
    },
  );

// Log when the worker is ready.
void documentProcessingWorker.waitUntilReady().then(() => {
  logger.info("Document processing worker is ready");
}).catch((error: unknown) => {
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