import { Queue } from "bullmq";
import redisConnection from "../config/redis.js";
import logger from "../utils/logger.js";

const TEST_QUEUE_NAME = "bullmq-deduplication-test";

async function testBullMQDeduplication(): Promise<void> {
  const testQueue = new Queue(TEST_QUEUE_NAME, {
    connection: redisConnection,
  });

  try {
    logger.info("Starting BullMQ deduplication test...");

    // Use a unique ID for this test run.
    const deduplicationId = `test-dedup-${Date.now()}`;

    // Add the first job.
    const firstJob = await testQueue.add(
      "test-job",
      { message: "First job" },
      {
        deduplication: {
          id: deduplicationId,
        },
      },
    );

    logger.info(
      { jobId: firstJob.id },
      "First job added",
    );

    // Attempt to add another job with the same deduplication ID.
    const secondJob = await testQueue.add(
      "test-job",
      { message: "Second job" },
      {
        deduplication: {
          id: deduplicationId,
        },
      },
    );

    logger.info(
      { jobId: secondJob.id },
      "Second job submission completed",
    );

    // Both submissions should resolve to the same existing job.
    if (firstJob.id !== secondJob.id) {
      throw new Error(
        "BullMQ deduplication failed: different job IDs were returned.",
      );
    }

    // Verify only one waiting job exists.
    const waitingJobs = await testQueue.getWaiting();

    const matchingJobs = waitingJobs.filter(
      (job) => job.id === firstJob.id,
    );

    if (matchingJobs.length !== 1) {
      throw new Error(
        `Expected one waiting job, found ${matchingJobs.length}.`,
      );
    }

    logger.info(
      {
        firstJobId: firstJob.id,
        secondJobId: secondJob.id,
        waitingJobCount: matchingJobs.length,
      },
      "BullMQ deduplication verified successfully",
    );
  } catch (error) {
    logger.error(
      { err: error },
      "BullMQ deduplication test failed",
    );

    process.exitCode = 1;
  } finally {
    // Remove test jobs and close the temporary queue.
    await testQueue.obliterate({ force: true });
    await testQueue.close();

    await redisConnection.quit();
  }
}

await testBullMQDeduplication();