import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  Queue,
  Worker,
  QueueEvents,
} from "bullmq";

import redisConnection from "../config/redis.js";

const QUEUE_NAME = `document-recovery-test-${randomUUID()}`;

const queue = new Queue(QUEUE_NAME, {
  connection: redisConnection,
});

const queueEvents = new QueueEvents(QUEUE_NAME, {
  connection: redisConnection,
});

let workerAStarted = false;
let workerBProcessed = false;

let resolveWorkerAStarted!: () => void;

const workerAStartedPromise = new Promise<void>((resolve) => {
  resolveWorkerAStarted = resolve;
});

// Worker A simulates an unexpected stop.
const workerA = new Worker(
  QUEUE_NAME,
  async (job) => {
    console.log("\n========== WORKER A ==========");
    console.log("Job ID:", job.id);
    console.log("Job data:", job.data);
    console.log("Worker A received the job.");

    workerAStarted = true;
    resolveWorkerAStarted();

    console.log("Worker A is now simulating an unexpected stop.");

    // Never complete this job.
    // The test will forcefully close Worker A.
    await new Promise<void>(() => {});
  },
  {
    connection: redisConnection,
    concurrency: 1,
    lockDuration: 3000,
    stalledInterval: 1000,
    maxStalledCount: 1,
  },
);

// Worker B recovers and processes the stalled job.
const workerB = new Worker(
  QUEUE_NAME,
  async (job) => {
    console.log("\n========== WORKER B ==========");
    console.log("Job ID:", job.id);
    console.log("Job data:", job.data);
    console.log("Worker B recovered the job.");

    workerBProcessed = true;

    console.log("Worker B is processing the job...");
    console.log("Worker B completed the job successfully.");

    return {
      status: "recovered",
      jobId: job.id,
    };
  },
  {
    connection: redisConnection,
    concurrency: 1,
    lockDuration: 3000,
    stalledInterval: 1000,
    maxStalledCount: 1,
  },
);

async function runTest(): Promise<void> {
  try {
    console.log("Starting BullMQ queue recovery test...");

    await Promise.all([
      queue.waitUntilReady(),
      queueEvents.waitUntilReady(),
      workerA.waitUntilReady(),
      workerB.waitUntilReady(),
    ]);

    console.log("\nAll queue components are ready.");

    // Add a job to the temporary queue.
    const job = await queue.add(
      "recovery-test",
      {
        message: "Test worker recovery",
      },
      {
        attempts: 3,
        removeOnComplete: false,
        removeOnFail: false,
      },
    );

    console.log("\nJob added successfully.");
    console.log("Job ID:", job.id);

    // Wait until Worker A receives the job.
    await Promise.race([
      workerAStartedPromise,
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error("Worker A did not receive the job")),
          10000,
        );
      }),
    ]);

    assert.equal(workerAStarted, true);

    console.log("\nWorker A successfully received the job.");

    // Stop Worker A without waiting for its active job.
    console.log("\nForcefully stopping Worker A...");

    await workerA.close(true);

    console.log("Worker A stopped.");

    // Worker B should recover the stalled job after its lock expires.
    console.log("\nWaiting for Worker B to recover the stalled job...");

    const result = await job.waitUntilFinished(
      queueEvents,
      20000,
    );

    assert.equal(workerBProcessed, true);
    assert.equal(result.status, "recovered");
    assert.equal(result.jobId, job.id);

    console.log("\n========== FINAL RESULT ==========");

    console.log("Worker A started:", workerAStarted);
    console.log("Worker A stopped unexpectedly: YES");
    console.log("Worker B recovered job:", workerBProcessed);
    console.log("Final job state:", await job.getState());
    console.log("Final result:", result);

    console.log("\nPASS: BullMQ successfully recovered the stalled job.");
  } catch (error) {
    console.error("\nFAIL: Queue recovery test failed.");
    console.error(error);

    process.exitCode = 1;
  } finally {
    await workerA.close(true).catch(() => {});
    await workerB.close(true).catch(() => {});
    await queueEvents.close().catch(() => {});

    await queue.obliterate({ force: true }).catch(() => {});
    await queue.close().catch(() => {});

    console.log("\nTemporary recovery test queue cleaned up.");
  }
}

await runTest();