import { randomUUID } from "node:crypto";

import redisConnection from "../config/redis.js";

import {
  documentProcessingQueue,
} from "../modules/queue/document-processing.queue.js";

import logger from "../utils/logger.js";

async function testDocumentQueue(): Promise<void> {
  try {
    logger.info("Testing document processing queue...");

    // Create sample job data.
    const jobData = {
      documentId: randomUUID(),
      userId: randomUUID(),
    };

    // Add a job to BullMQ.
    const job = await documentProcessingQueue.add(
      "process-document",
      jobData,
    );

    logger.info(
      {
        jobId: job.id,
        jobName: job.name,
        jobData: job.data,
      },
      "Document processing job added",
    );

    // Retrieve the job from the queue.
    const retrievedJob =
      await documentProcessingQueue.getJob(job.id!);

    if (!retrievedJob) {
      throw new Error("Job was not found in the queue");
    }

    // Verify job data.
    if (
      retrievedJob.data.documentId !== jobData.documentId ||
      retrievedJob.data.userId !== jobData.userId
    ) {
      throw new Error("Retrieved job data does not match");
    }

    // Check the job state.
    const jobState = await retrievedJob.getState();

    logger.info(
      {
        jobId: retrievedJob.id,
        state: jobState,
      },
      "Retrieved job successfully",
    );

    // if (jobState !== "waiting") {
    //   throw new Error(
    //     `Expected waiting state, received ${jobState}`,
    //   );
    // }

    logger.info("Document processing queue test passed");
  } catch (error) {
    logger.error(
      { err: error },
      "Document processing queue test failed",
    );

    process.exitCode = 1;
  } finally {
    // Close BullMQ queue and Redis connection.
    await documentProcessingQueue.close();
    await redisConnection.quit();
  }
}

await testDocumentQueue();