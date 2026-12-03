import logger from "../utils/logger.js";
import { documentProcessingWorker } from "../modules/queue/document-processing.worker.js";

// Gracefully shut down the worker.
async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down document processing worker");

  try {
    await documentProcessingWorker.close();

    logger.info("Document processing worker stopped successfully");

    process.exit(0);
  } catch (error) {
    logger.error(
      { err: error },
      "Failed to shut down document processing worker",
    );

    process.exit(1);
  }
}

// Handle termination signals.
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});