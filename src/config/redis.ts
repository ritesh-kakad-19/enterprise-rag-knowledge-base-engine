import {Redis} from "ioredis";

import { env } from "./env.js";
import logger from "../utils/logger.js";

// Create a reusable Redis connection.
const redisConnection = new Redis({
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  password: env.REDIS_PASSWORD,

  // BullMQ requires this value to be unlimited.
  maxRetriesPerRequest: null,

  // Automatically reconnect when the Redis connection is lost.
  retryStrategy(times) {
    const delay = Math.min(times * 500, 5000);

    logger.warn(
      { attempt: times, delay },
      "Retrying Redis connection",
    );

    return delay;
  },

  // Verify Redis connectivity before considering the connection ready.
  enableReadyCheck: true,
});

// Log successful connection.
redisConnection.on("connect", () => {
  logger.info("Redis connection established");
});

// Log when Redis is ready.
redisConnection.on("ready", () => {
  logger.info("Redis is ready to accept commands");
});

// Log Redis errors.
redisConnection.on("error", (error: Error) => {
  logger.error({ err: error }, "Redis connection error");
});

// Log connection closure.
redisConnection.on("close", () => {
  logger.warn("Redis connection closed");
});

export default redisConnection;