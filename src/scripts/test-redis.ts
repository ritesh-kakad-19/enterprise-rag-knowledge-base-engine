import redisConnection from "../config/redis.js";
import logger from "../utils/logger.js";

async function testRedisConnection(): Promise<void> {
  try {
    logger.info("Testing Redis connection...");

    // Check whether Redis responds.
    const pingResponse = await redisConnection.ping();

    if (pingResponse !== "PONG") {
      throw new Error("Unexpected Redis PING response");
    }

    logger.info("Redis PING successful");

    // Test storing a value.
    await redisConnection.set(
      "rag:test:key",
      "Redis connection is working",
      "EX",
      60,
    );

    // Retrieve the stored value.
    const storedValue = await redisConnection.get("rag:test:key");

    if (storedValue !== "Redis connection is working") {
      throw new Error("Redis SET/GET test failed");
    }

    logger.info(
      { storedValue },
      "Redis SET/GET test successful",
    );

    // Clean up test data.
    await redisConnection.del("rag:test:key");

    logger.info("Redis connection test passed");
  } catch (error) {
    logger.error(
      { err: error },
      "Redis connection test failed",
    );

    process.exitCode = 1;
  } finally {
    // Close Redis connection after testing.
    await redisConnection.quit();
  }
}

await testRedisConnection();