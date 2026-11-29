import { generateEmbeddings } from "../modules/embeddings/embedding.service.js";
import { searchSimilarChunks } from "../modules/embeddings/semantic-search.repository.js";
import logger from "../utils/logger.js";

async function testSemanticSearch(): Promise<void> {
  try {
    // Get document ID from command-line arguments.
    const documentId = process.argv[2] || undefined;

    // Get the user's test question.
    const query =
      process.argv.slice(3).join(" ") ||
      "What information does this document contain?";

    console.log("\n========== SEMANTIC SEARCH TEST ==========\n");

    console.log("Query:", query);

    if (documentId) {
      console.log("Document ID:", documentId);
    } else {
      console.log("Searching across all stored documents.");
    }

    // Step 1: Generate query embedding using the existing embedding service.
    const embeddingResult = await generateEmbeddings(
      [query],
      "RETRIEVAL_QUERY",
    );

    const queryEmbedding = embeddingResult.embeddings[0]?.values;

    if (!queryEmbedding) {
      throw new Error("Failed to generate query embedding.");
    }

    console.log("\nQuery embedding generated.");
    console.log("Dimensions:", queryEmbedding.length);

    // Step 2: Search PostgreSQL for similar chunks.
    const results = await searchSimilarChunks({
      queryEmbedding,
      topK: 5,
      documentId,
    });

    // Step 3: Display retrieved chunks.
    console.log("\n========== SEARCH RESULTS ==========\n");

    if (results.length === 0) {
      console.log("No matching chunks found.");
      return;
    }

    results.forEach((result, index) => {
      console.log(`RESULT ${index + 1}`);
      console.log("Chunk ID:", result.id);
      console.log("Document ID:", result.documentId);
      console.log("Chunk Index:", result.chunkIndex);
      console.log("Distance:", result.distance);
      console.log("Embedding Model:", result.embeddingModel);
      console.log("Text Preview:", result.text.slice(0, 300));
      console.log("----------------------------------");
    });

    console.log("\nTotal results:", results.length);

    console.log("\nSemantic search test passed.");
  } catch (error) {
    logger.error({ error }, "Semantic search test failed");

    console.error("\nSemantic search test failed.");

    process.exitCode = 1;
  }
}

await testSemanticSearch();