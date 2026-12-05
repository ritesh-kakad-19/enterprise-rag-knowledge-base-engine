import redisConnection from "../config/redis.js";
import { documentProcessingQueue } from "../modules/queue/document-processing.queue.js";
import logger from "../utils/logger.js";

async function testDocumentQueue(): Promise<void> {
  try {
    logger.info("Testing document processing queue...");

    // Get the existing document ID from command-line arguments.
    const documentId = process.argv[2];

    if (!documentId) {
      throw new Error(
        "Please provide an existing document ID.",
      );
    }

    // User ID is not used by the worker yet.
    // It will be used for ownership validation in a later part.
    const userId = "cb943397-5744-4545-af04-f98c334db72c";

    // Add a document processing job.
    const job = await documentProcessingQueue.add(
      "process-document",
      {
        documentId,
        userId,
      },
    );

    logger.info(
      {
        jobId: job.id,
        jobName: job.name,
        jobData: job.data,
      },
      "Document processing job added",
    );

    // Wait for the worker to process the job.
    const timeoutMs = 30000;
    const startTime = Date.now();

    let jobState = await job.getState();

    while (
      jobState !== "completed" &&
      jobState !== "failed" &&
      Date.now() - startTime < timeoutMs
    ) {
      await new Promise((resolve) => setTimeout(resolve, 500));

      jobState = await job.getState();
    }

    logger.info(
      {
        jobId: job.id,
        state: jobState,
      },
      "Final document processing job state",
    );

    if (jobState !== "completed") {
      throw new Error(
        `Expected completed state, received ${jobState}`,
      );
    }

    // Fetch the latest job information from Redis.
    const completedJob = await documentProcessingQueue.getJob(job.id!);

    if (!completedJob) {
      throw new Error("Completed job could not be retrieved from Redis.");
    }

    // Read the worker's returned result.
    const result = completedJob.returnvalue;


    logger.info(
      { result },
      "Worker result retrieved successfully",
    );

    if (!result || result.status !== "stored") {
      throw new Error("Document vector storage failed.");
    }

    if (result.chunkCount <= 0) {
      throw new Error("No document chunks were generated.");
    }

    if (result.embeddingCount !== result.chunkCount) {
      throw new Error("Embedding count mismatch.");
    }

    if (result.storedChunkCount !== result.chunkCount) {
      throw new Error("Stored chunk count mismatch.");
    }

    if (result.embeddingDimensions !== 768) {
      throw new Error("Unexpected embedding dimensions.");
    }

    logger.info(
      {
        documentId: result.documentId,
        chunkCount: result.chunkCount,
        embeddingCount: result.embeddingCount,
        storedChunkCount: result.storedChunkCount,
        embeddingModel: result.embeddingModel,
        embeddingDimensions: result.embeddingDimensions,
      },
      "Document vector storage result verified",
    );

    logger.info("Document processing queue test passed");
  } catch (error) {
    logger.error(
      { err: error },
      "Document processing queue test failed",
    );

    process.exitCode = 1;
  } finally {
    await documentProcessingQueue.close();
    await redisConnection.quit();
  }
}

await testDocumentQueue();