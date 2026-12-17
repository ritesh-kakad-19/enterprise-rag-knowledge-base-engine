import assert from "node:assert/strict";

import pool from "../config/database.js";

import { generateRagResponse } from "../modules/rag/rag.service.js";

/**
 * End-to-end RAG pipeline test.
 *
 * This test uses:
 * - A real document from PostgreSQL
 * - Stored document chunks and embeddings
 * - Gemini embedding API
 * - Semantic search
 * - Gemini answer generation
 * - Citation validation
 *
 * Usage:
 * npm run test:rag-pipeline -- <document-id> "Your question"
 */

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  const documentId = args[0];
  const query = args.slice(1).join(" ").trim();

  // Validate required command-line arguments.
  if (!documentId || !query) {
    throw new Error(
      'Usage: npm run test:rag-pipeline -- <document-id> "Your question"',
    );
  }

  // Validate the document ID format before querying PostgreSQL.
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(documentId)) {
    throw new Error("Invalid document ID format");
  }

  console.log("\n========== RAG PIPELINE TEST ==========\n");

  console.log("Document ID:");
  console.log(documentId);

  console.log("\nQuestion:");
  console.log(query);

  /**
   * Step 1:
   * Verify that the document exists.
   */
  const documentResult = await pool.query<{ id: string; user_id: string; }>(
    `
    SELECT id, user_id
    FROM documents
    WHERE id = $1::uuid
    `,
    [documentId],
  );

  assert.equal(
    documentResult.rows.length,
    1,
    "Document does not exist in the database",
  );

  /**
   * Step 2:
   * Verify that the document has stored chunks.
   */
  const chunkResult = await pool.query<{ chunk_count: string }>(
    `
    SELECT COUNT(*) AS chunk_count
    FROM document_chunks
    WHERE document_id = $1::uuid
    `,
    [documentId],
  );

  const chunkCount = Number(
    chunkResult.rows[0]?.chunk_count ?? 0,
  );

  assert.ok(
    chunkCount > 0,
    "Document has no stored chunks",
  );

  console.log("\nStored chunks:");
  console.log(chunkCount);

  /**
   * Step 3:
   * Execute the complete RAG pipeline.
   */
  console.log("\nStarting complete RAG pipeline...\n");

  const response = await generateRagResponse({
    userId: documentResult.rows[0].user_id,
    query,
    documentId,
    topK: 5,
  });

  /**
   * Step 4:
   * Validate the generated answer.
   */
  assert.ok(
    typeof response.answer === "string",
    "Answer should be a string",
  );

  assert.ok(
    response.answer.trim().length > 0,
    "Answer should not be empty",
  );

  /**
   * Step 5:
   * Validate the returned sources.
   */
  assert.ok(
    Array.isArray(response.sources),
    "Sources should be an array",
  );

  assert.ok(
    response.sources.length > 0,
    "No cited sources were returned",
  );

  /**
   * Step 6:
   * Extract citation numbers from the answer.
   */
  const citationPattern = /\[(\d+)\]/g;

  const citationNumbers = new Set<number>();

  let match: RegExpExecArray | null;

  while (
    (match = citationPattern.exec(response.answer)) !== null
  ) {
    citationNumbers.add(Number(match[1]));
  }

  assert.ok(
    citationNumbers.size > 0,
    "Generated answer does not contain citations",
  );

  /**
   * Step 7:
   * Verify that every citation in the answer
   * has a corresponding source.
   */
  const sourceCitationNumbers = new Set(
    response.sources.map((source) => source.citationNumber),
  );

  for (const citationNumber of citationNumbers) {
    assert.ok(
      sourceCitationNumbers.has(citationNumber),
      `Citation [${citationNumber}] has no matching source`,
    );
  }

  /**
   * Step 8:
   * Validate source metadata.
   */
  for (const source of response.sources) {
    assert.equal(
      source.documentId,
      documentId,
      "Source belongs to a different document",
    );

    assert.ok(
      source.chunkId.length > 0,
      "Source chunk ID should not be empty",
    );

    assert.ok(
      Number.isInteger(source.chunkIndex),
      "Chunk index should be an integer",
    );

    assert.ok(
      source.text.trim().length > 0,
      "Source text should not be empty",
    );

    assert.ok(
      Number.isFinite(source.distance),
      "Source distance should be a finite number",
    );
  }

  /**
   * Step 9:
   * Print the final result.
   */
  console.log("\n========== GENERATED ANSWER ==========\n");

  console.log(response.answer);

  console.log("\n========== CITED SOURCES ==========\n");

  for (const source of response.sources) {
    console.log(`Citation: [${source.citationNumber}]`);
    console.log(`Document ID: ${source.documentId}`);
    console.log(`Chunk Index: ${source.chunkIndex}`);
    console.log(`Distance: ${source.distance}`);

    console.log("\nSource Text:");
    console.log(source.text.slice(0, 300));

    console.log("\n------------------------------------\n");
  }

  console.log("RAG pipeline test passed");
}

/**
 * Catch errors instead of allowing an unhandled rejection.
 *
 * This also helps avoid abrupt process termination
 * during failed tests.
 */
main()
  .catch((error: unknown) => {
    console.error("\nRAG pipeline test failed");

    if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error(error);
    }

    process.exitCode = 1;
  })
  .finally(async () => {
    // Close the PostgreSQL pool used by this script.
    await pool.end();
  });