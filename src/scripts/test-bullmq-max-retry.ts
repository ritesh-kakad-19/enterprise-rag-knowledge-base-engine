import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  Queue,
  Worker,
  QueueEvents,
  Job,
} from "bullmq";

import redisConnection from "../config/redis.js";

const QUEUE_NAME = `document-max-retry-test-${randomUUID()}`;

const queue = new Queue(QUEUE_NAME, {
  connection: redisConnection,
});

const queueEvents = new QueueEvents(QUEUE_NAME, {
  connection: redisConnection,
});

let attempts = 0;

const worker = new Worker(
  QUEUE_NAME,
  async (job: Job) => {
    attempts++;

    console.log("\n========================================");
    console.log(`PROCESSING ATTEMPT ${attempts}`);
    console.log("========================================");

    console.log("Job ID:", job.id);
    console.log("Job Name:", job.name);
    console.log("Job Data:", job.data);
    console.log("Attempt Number:", attempts);
    console.log("Maximum Attempts:", job.opts.attempts);
    console.log("Previous Attempts Made:", job.attemptsMade);
    console.log("Timestamp:", new Date().toISOString());

    console.log("\nSimulating document processing...");

    await new Promise((resolve) => setTimeout(resolve, 1000));

    console.log("Processing failed intentionally.");

    throw new Error(
      `Simulated failure during attempt ${attempts}`,
    );
  },
  {
    connection: redisConnection,
    concurrency: 1,
  },
);

// Logs every failed attempt.
worker.on("failed", (job, error) => {
  console.log("\n----------------------------------------");
  console.log("JOB FAILURE EVENT");
  console.log("----------------------------------------");

  console.log("Job ID:", job?.id);
  console.log("Failed Attempt:", job?.attemptsMade);
  console.log("Maximum Attempts:", job?.opts.attempts);
  console.log("Error:", error.message);

  if (job && job.attemptsMade < (job.opts.attempts ?? 1)) {
    console.log("Status: Waiting for automatic retry");
  } else {
    console.log("Status: Maximum retry limit reached");
  }

  console.log("----------------------------------------");
});

// Logs when the job finally fails.
worker.on("error", (error) => {
  console.error("Worker error:", error.message);
});

async function runTest(): Promise<void> {
  try {
    console.log("\n========================================");
    console.log("BULLMQ MAXIMUM RETRY TEST");
    console.log("========================================");

    await Promise.all([
      queue.waitUntilReady(),
      queueEvents.waitUntilReady(),
      worker.waitUntilReady(),
    ]);

    console.log("Redis connected.");
    console.log("Worker ready.");
    console.log("Queue:", QUEUE_NAME);

    const job = await queue.add(
      "maximum-retry-test",
      {
        documentName: "test-document.pdf",
        documentId: randomUUID(),
        test: true,
      },
      {
        attempts: 3,

        backoff: {
          type: "exponential",
          delay: 1000,
        },

        removeOnComplete: true,
        removeOnFail: false,
      },
    );

    console.log("\nJob added successfully.");
    console.log("Job ID:", job.id);
    console.log("Configured maximum attempts: 3");

    let finalFailureObserved = false;

    try {
      await job.waitUntilFinished(queueEvents, 30000);
    } catch (error) {
      finalFailureObserved = true;

      console.log("\n========================================");
      console.log("FINAL JOB FAILURE");
      console.log("========================================");

      console.log(
        "Error:",
        error instanceof Error ? error.message : error,
      );
    }

    const failedJob = await queue.getJob(job.id!);

    assert.ok(failedJob, "Failed job should exist");

    const finalState = await failedJob.getState();

    console.log("\n========================================");
    console.log("FINAL TEST RESULTS");
    console.log("========================================");

    console.log("Job ID:", failedJob.id);
    console.log("Total Attempts:", attempts);
    console.log("BullMQ Attempts Made:", failedJob.attemptsMade);
    console.log("Final Job State:", finalState);

    assert.equal(finalFailureObserved, true);
    assert.equal(attempts, 3);
    assert.equal(failedJob.attemptsMade, 3);
    assert.equal(finalState, "failed");

    console.log("\nPASS: Maximum retry test successful.");
    console.log("BullMQ stopped after exactly 3 attempts.");
  } catch (error) {
    console.error("\nFAIL: Maximum retry test failed.");
    console.error(error);

    process.exitCode = 1;
  } finally {
    await worker.close();
    await queueEvents.close();
    await queue.obliterate({ force: true });
    await queue.close();

    // Close the shared Redis connection.
    await redisConnection.quit();


    console.log("\nTemporary test queue cleaned up.");
  }
}

await runTest();