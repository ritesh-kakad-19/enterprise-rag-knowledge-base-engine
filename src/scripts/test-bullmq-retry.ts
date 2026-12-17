import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  Queue,
  Worker,
  QueueEvents,
} from "bullmq";

import redisConnection from "../config/redis.js";

const QUEUE_NAME = `document-retry-test-${randomUUID()}`;

const queue = new Queue(QUEUE_NAME, {
  connection: redisConnection,
});

const queueEvents = new QueueEvents(QUEUE_NAME, {
  connection: redisConnection,
});

let attempts = 0;

const worker = new Worker(
  QUEUE_NAME,
  async () => {
    attempts++;

    console.log(`Processing attempt: ${attempts}`);

    // Simulate a temporary failure on the first attempt.
    if (attempts === 1) {
      throw new Error("Simulated temporary failure");
    }

    console.log("Processing succeeded!");

    return {
      status: "completed",
      attempts,
    };
  },
  {
    connection: redisConnection,
    concurrency: 1,
  },
);

async function runTest(): Promise<void> {
  try {
    console.log("Starting BullMQ retry test...");

    await Promise.all([
      queue.waitUntilReady(),
      queueEvents.waitUntilReady(),
      worker.waitUntilReady(),
    ]);

    const job = await queue.add(
      "retry-test",
      { test: true },
      {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );

    const result = await job.waitUntilFinished(
      queueEvents,
      30000,
    );

    assert.equal(attempts, 2);
    assert.equal(result.status, "completed");

    console.log("\nPASS: BullMQ retried the failed job.");
    console.log("Total attempts:", attempts);
    console.log("Final result:", result);
  } catch (error) {
    console.error("\nFAIL: BullMQ retry test failed.");
    console.error(error);

    process.exitCode = 1;
  } finally {
    await worker.close();
    await queueEvents.close();
    await queue.obliterate({ force: true });
    await queue.close();

    // Close the shared Redis connection.
    await redisConnection.quit();

    console.log("Temporary test queue cleaned up.");
  }
}

await runTest();