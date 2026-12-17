import assert from "node:assert/strict";

import { semanticSearch } from "../modules/embeddings/semantic-search.service.js";
import { semanticSearchConfig } from "../config/semantic-search.js";
import logger from "../utils/logger.js";
import pool from "../config/database.js";

async function testSemanticSearch(): Promise<void> {
  try {
    /**
     * Command-line arguments:
     *
     * npm run test:semantic-search -- <documentId> "<query>"
     *
     * Example:
     * npm run test:semantic-search -- 69646142-... "What information does this document contain?"
     */

    const documentId = process.argv[2] || undefined;

    const query = process.argv.slice(3).join(" ");

    let userId = process.env.TEST_USER_ID;

    // Validate test input.
    assert.ok(
      query.trim().length > 0,
      'Please provide a query. Example: npm run test:semantic-search -- <documentId> "What is database security?"',
    );

    console.log("\n========== SEMANTIC SEARCH TEST ==========\n");

    console.log("Query:", query);

    if (documentId) {
      console.log("Document ID:", documentId);
      const documentResult = await pool.query<{ user_id: string }>(
        `
    SELECT user_id
    FROM documents
    WHERE id = $1::uuid
    `,
        [documentId],
      );

      assert.ok(
        documentResult.rows.length > 0,
        "Document does not exist.",
      );

      userId = documentResult.rows[0].user_id;
    } else {
      console.log("Searching across all stored documents.");
    }

    assert.ok(
      userId,
      "User ID not found. Provide TEST_USER_ID when searching without a document ID.",
    );

    console.log("Requested results:", semanticSearchConfig.topK);

    // Step 1: Execute the complete semantic search service.
    const results = await semanticSearch({
      userId,
      query,
      topK: semanticSearchConfig.topK,
      documentId,
    });

    console.log("\n========== SEARCH RESULTS ==========\n");

    // Step 2: Verify the result count.
    assert.ok(
      results.length <= semanticSearchConfig.topK,
      `Expected at most ${semanticSearchConfig.topK} results, received ${results.length}.`,
    );

    console.log("Total results:", results.length);

    // Step 3: Verify each returned result.
    for (const [index, result] of results.entries()) {
      assert.ok(result.id.length > 0, "Chunk ID must not be empty.");

      assert.ok(
        result.documentId.length > 0,
        "Document ID must not be empty.",
      );

      assert.ok(
        Number.isInteger(result.chunkIndex) && result.chunkIndex >= 0,
        "Chunk index must be a non-negative integer.",
      );

      assert.ok(
        result.text.trim().length > 0,
        "Chunk text must not be empty.",
      );

      assert.ok(
        Number.isFinite(result.distance),
        "Distance must be a finite number.",
      );

      assert.ok(
        result.embeddingModel.length > 0,
        "Embedding model must not be empty.",
      );

      // Verify optional document filtering.
      if (documentId) {
        assert.equal(
          result.documentId,
          documentId,
          "Search returned a chunk from a different document.",
        );
      }

      // Verify results are sorted by ascending cosine distance.
      if (index > 0) {
        assert.ok(
          results[index - 1].distance <= result.distance,
          "Search results are not sorted by ascending distance.",
        );
      }

      console.log(`\nRESULT ${index + 1}`);
      console.log("Chunk ID:", result.id);
      console.log("Document ID:", result.documentId);
      console.log("Chunk Index:", result.chunkIndex);
      console.log("Distance:", result.distance);
      console.log("Embedding Model:", result.embeddingModel);
      console.log("Text Preview:", result.text.slice(0, 300));
      console.log("----------------------------------");
    }

    console.log("\nAll search result validations passed.");
    console.log("Semantic search test passed.");
  } catch (error) {
    logger.error(
      { error },
      "Semantic search test failed",
    );

    console.error("\nSemantic search test failed.");

    process.exitCode = 1;
  }
}

await testSemanticSearch();
await pool.end();