import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { Queue, Worker, QueueEvents } from "bullmq";
import { Redis } from "ioredis";

const execFileAsync = promisify(execFile);

const TEST_REDIS_PORT = 6380;
const CONTAINER_NAME = `rag-redis-recovery-${randomUUID()}`;
const QUEUE_NAME = `redis-recovery-${randomUUID()}`;

const redis = new Redis({
  host: "127.0.0.1",
  port: TEST_REDIS_PORT,
  maxRetriesPerRequest: null,

  retryStrategy(times) {
    return Math.min(times * 500, 2000);
  },

  enableReadyCheck: true,
});

redis.on("error", (error) => {
  console.log("Redis connection error:", error.message);
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForInitialConnection(): Promise<void> {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      const response = await redis.ping();

      if (response === "PONG") {
        return;
      }
    } catch {
      await sleep(1000);
    }
  }

  throw new Error("Initial Redis connection failed");
}

function waitForRedisReconnect(): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      redis.off("ready", onReady);
      reject(new Error("Redis reconnection timed out"));
    }, 30000);

    const onReady = () => {
      clearTimeout(timeout);
      console.log("Redis reconnected successfully!");
      resolve();
    };

    redis.once("ready", onReady);
  });
}

async function runTest(): Promise<void> {
  let queue: Queue | undefined;
  let queueEvents: QueueEvents | undefined;
  let worker: Worker | undefined;

  try {
    console.log("\nStarting Redis connection recovery test...\n");

    // Step 1: Start isolated Redis container.
    console.log("Step 1: Starting isolated Redis container...");

    await execFileAsync("docker", [
      "run",
      "-d",
      "--name",
      CONTAINER_NAME,
      "-p",
      `${TEST_REDIS_PORT}:6379`,
      "redis:7-alpine",
      "redis-server",
      "--appendonly",
      "yes",
      "--appendfsync",
      "always",
    ]);

    // Step 2: Wait for Redis.
    console.log("Step 2: Waiting for Redis connection...");

    await waitForInitialConnection();

    console.log("Redis connection established.");

    // Step 3: Create queue.
    console.log("\nStep 3: Creating BullMQ queue...");

    queue = new Queue(QUEUE_NAME, {
      connection: redis,
    });

    queueEvents = new QueueEvents(QUEUE_NAME, {
      connection: redis,
    });

    await Promise.all([
      queue.waitUntilReady(),
      queueEvents.waitUntilReady(),
    ]);

    // Step 4: Add a job before Redis shutdown.
    console.log("\nStep 4: Adding a job to Redis...");

    const job = await queue.add(
      "recovery-test",
      {
        message: "Testing Redis recovery",
      },
      {
        jobId: "redis-recovery-job-1",
      },
    );

    console.log("Job added:", job.id);

    // Step 5: Stop Redis.
    console.log("\nStep 5: Stopping Redis container...");

    await execFileAsync("docker", [
      "stop",
      "--time",
      "2",
      CONTAINER_NAME,
    ]);

    console.log("Redis container stopped.");

    await sleep(1000);

    // Register listener before restarting Redis.
    const reconnectPromise = waitForRedisReconnect();

    // Step 6: Restart Redis.
    console.log("\nStep 6: Restarting Redis...");

    await execFileAsync("docker", [
      "start",
      CONTAINER_NAME,
    ]);

    console.log("Redis container restarted.");

    await reconnectPromise;

    // Step 7: Verify job persistence.
    console.log("\nStep 7: Checking previously queued job...");

    const recoveredJob = await queue.getJob(
      "redis-recovery-job-1",
    );

    assert.ok(
      recoveredJob,
      "Previously queued job was not recovered",
    );

    console.log("Previously queued job recovered.");
    console.log("Job ID:", recoveredJob.id);
    console.log("Job state:", await recoveredJob.getState());

    // Step 8: Start worker.
    console.log("\nStep 8: Starting worker...");

    worker = new Worker(
      QUEUE_NAME,
      async (currentJob) => {
        console.log("\nWorker received job.");
        console.log("Job data:", currentJob.data);

        return {
          status: "completed",
          message: currentJob.data.message,
        };
      },
      {
        connection: redis,
        concurrency: 1,
      },
    );

    await worker.waitUntilReady();

    // Step 9: Wait for recovered job completion.
    console.log("\nStep 9: Waiting for job completion...");

    const result = await recoveredJob.waitUntilFinished(
      queueEvents,
      30000,
    );

    assert.equal(result.status, "completed");

    const finalState = await recoveredJob.getState();

    assert.equal(finalState, "completed");

    console.log("\n========== FINAL RESULT ==========");
    console.log("Redis recovered: YES");
    console.log("Previously queued job recovered: YES");
    console.log("Job processed: YES");
    console.log("Final job state:", finalState);
    console.log("Result:", result);

    console.log(
      "\nPASS: Redis connection recovery test successful!",
    );
  } catch (error) {
    console.error("\nFAIL: Redis recovery test failed.");
    console.error(error);

    process.exitCode = 1;
  } finally {
    console.log("\nCleaning up test resources...");

    if (worker) {
      await worker.close().catch(() => undefined);
    }

    if (queueEvents) {
      await queueEvents.close().catch(() => undefined);
    }

    if (queue) {
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close().catch(() => undefined);
    }

    redis.disconnect();

    await execFileAsync("docker", [
      "rm",
      "-f",
      CONTAINER_NAME,
    ]).catch(() => undefined);

    console.log("Test resources cleaned up.");
  }
}

await runTest();