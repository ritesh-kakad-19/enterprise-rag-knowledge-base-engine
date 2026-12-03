import { Queue } from "bullmq";

import redisConnection from "../../config/redis.js";

import type { DocumentProcessingJobData } from "./queue.types.js";

import logger from "../../utils/logger.js";

// Name of the document processing queue.
export const DOCUMENT_PROCESSING_QUEUE =
  "document-processing";

// Create BullMQ queue using the existing Redis connection.
export const documentProcessingQueue =
  new Queue<DocumentProcessingJobData>(
    DOCUMENT_PROCESSING_QUEUE,
    {
      connection: redisConnection,

      // Default configuration for every job.
      defaultJobOptions: {
        attempts: 3,

        backoff: {
          type: "exponential",
          delay: 2000,
        },

        removeOnComplete: {
          age: 24 * 60 * 60,
          count: 1000,
        },

        removeOnFail: {
          age: 7 * 24 * 60 * 60,
        },
      },
    },
  );

// Log when the queue has connected to Redis.
void documentProcessingQueue
  .waitUntilReady()
  .then(() => {
    logger.info("Document processing queue is ready");
  })
  .catch((error: unknown) => {
    logger.error(
      { err: error },
      "Failed to connect document processing queue to Redis",
    );
  });

// Log queue errors.
documentProcessingQueue.on("error", (error: Error) => {
  logger.error(
    { err: error },
    "Document processing queue error",
  );
});