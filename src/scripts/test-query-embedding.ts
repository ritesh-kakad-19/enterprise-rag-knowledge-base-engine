import { generateQueryEmbedding } from "../modules/embeddings/query-embedding.service.js";
import logger from "../utils/logger.js";

async function testQueryEmbedding(): Promise<void> {
  try {
    // Read the question from command-line arguments.
    const query = process.argv.slice(2).join(" ");

    if (!query.trim()) {
      throw new Error(
        'Please provide a query. Example: npm run test:query-embedding -- "What is database security?"',
      );
    }

    console.log("\n========== QUERY EMBEDDING TEST ==========\n");

    console.log("Query:", query);

    // Generate query embedding using our new service.
    const embedding = await generateQueryEmbedding(query);

    console.log("\nEmbedding generated successfully.");
    console.log("Dimensions:", embedding.dimensions);
    console.log("Vector length:", embedding.values.length);

    // Display only a small portion of the vector.
    console.log(
      "First 10 values:",
      embedding.values.slice(0, 10),
    );

    // Verify dimensions.
    if (embedding.values.length !== 768) {
      throw new Error(
        `Expected 768 dimensions, received ${embedding.values.length}.`,
      );
    }

    // Verify all vector values are finite.
    const hasInvalidValue = embedding.values.some(
      (value) => !Number.isFinite(value),
    );

    if (hasInvalidValue) {
      throw new Error("Embedding contains invalid values.");
    }

    console.log("\nQuery embedding test passed.");
  } catch (error) {
    logger.error(
      {
        error,
      },
      "Query embedding test failed",
    );

    console.error("\nQuery embedding test failed.");

    process.exitCode = 1;
  }
}

await testQueryEmbedding();