import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import pool from "../config/database.js";

import {
  claimDocumentForProcessing,
  failDocumentProcessing,
  markPendingDuplicatesAsFailed,
} from "../modules/documents/document.repository.js";

const TEST_USER_ID =
  "cb943397-5744-4545-af04-f98c334db72c";

const CONTENT_HASH = randomUUID().replaceAll("-", "").padEnd(64, "0");

const testDocumentIds: string[] = [];

const MAX_ATTEMPTS = 3;

async function createTestDocument(
  filename: string,
  contentHash: string,
): Promise<string> {
  const uniqueId = randomUUID();

  const result = await pool.query<{ id: string }>(
    `
      INSERT INTO documents (
        user_id,
        original_filename,
        stored_filename,
        mime_type,
        file_size,
        status,
        processing_status,
        content_hash
      )
      VALUES (
        $1,
        $2,
        $3,
        'text/plain',
        1,
        'uploaded',
        'pending',
        $4
      )
      RETURNING id
    `,
    [
      TEST_USER_ID,
      filename,
      `${uniqueId}.txt`,
      contentHash,
    ],
  );

  const documentId = result.rows[0].id;

  testDocumentIds.push(documentId);

  return documentId;
}

async function runTest(): Promise<void> {
  try {
    console.log("\nStarting final failure handling test...");

    // Create original document.
    const sourceDocumentId = await createTestDocument(
      "final-failure-original.txt",
      CONTENT_HASH,
    );

    // Create two pending duplicate documents.
    const duplicateOneId = await createTestDocument(
      "final-failure-duplicate-1.txt",
      CONTENT_HASH,
    );

    const duplicateTwoId = await createTestDocument(
      "final-failure-duplicate-2.txt",
      CONTENT_HASH,
    );

    console.log("\nCreated test documents:");
    console.log("Original:", sourceDocumentId);
    console.log("Duplicate 1:", duplicateOneId);
    console.log("Duplicate 2:", duplicateTwoId);

    // Simulate all three processing attempts.
    let finalError = "";

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      console.log(`\n========== ATTEMPT ${attempt} ==========`);

      const processingToken =
        await claimDocumentForProcessing(sourceDocumentId);

      assert.ok(
        processingToken,
        `Document should be claimed on attempt ${attempt}`,
      );

      console.log("Processing token:", processingToken);

      finalError = `Simulated permanent failure on attempt ${attempt}`;

      const failed = await failDocumentProcessing(
        sourceDocumentId,
        processingToken,
        finalError,
      );

      assert.equal(
        failed,
        true,
        "Current worker should be allowed to mark document failed",
      );

      console.log("Processing failed:", finalError);
      console.log("Document status updated to failed");
    }

    // Verify original document's final status.
    const sourceResult = await pool.query(
      `
        SELECT
          processing_status,
          processing_error,
          processing_started_at,
          processing_token,
          processed_at
        FROM documents
        WHERE id = $1
      `,
      [sourceDocumentId],
    );

    const source = sourceResult.rows[0];

    console.log("\nOriginal document final state:");
    console.log(source);

    assert.equal(source.processing_status, "failed");
    assert.equal(source.processing_error, finalError);
    assert.equal(source.processing_started_at, null);
    assert.equal(source.processing_token, null);
    assert.equal(source.processed_at, null);

    console.log("\nPASS: Original document failure verified.");

    // Simulate the final BullMQ failed event handler.
    console.log("\nMarking pending duplicates as failed...");

    const updatedDuplicates =
      await markPendingDuplicatesAsFailed(
        sourceDocumentId,
        finalError,
      );

    assert.equal(
      updatedDuplicates,
      2,
      "Both pending duplicates should be marked failed",
    );

    console.log("Updated duplicate documents:", updatedDuplicates);

    // Verify both duplicate documents.
    const duplicateResult = await pool.query(
      `
        SELECT
          id,
          processing_status,
          processing_error,
          processing_started_at,
          processing_token,
          processed_at
        FROM documents
        WHERE id = ANY($1::UUID[])
        ORDER BY id
      `,
      [[duplicateOneId, duplicateTwoId]],
    );

    console.log("\nDuplicate documents final state:");

    for (const duplicate of duplicateResult.rows) {
      console.log(duplicate);

      assert.equal(duplicate.processing_status, "failed");
      assert.ok(duplicate.processing_error);
      assert.equal(duplicate.processing_started_at, null);
      assert.equal(duplicate.processing_token, null);
      assert.equal(duplicate.processed_at, null);
    }

    assert.equal(duplicateResult.rows.length, 2);

    console.log("\nPASS: Both duplicate documents marked failed.");

    console.log("\nAll final failure handling tests passed!");

  } catch (error) {
    console.error("\nFinal failure handling test failed:");
    console.error(error);

    process.exitCode = 1;

  } finally {
    // Delete only temporary documents created by this test.
    if (testDocumentIds.length > 0) {
      await pool.query(
        `
          DELETE FROM documents
          WHERE id = ANY($1::UUID[])
        `,
        [testDocumentIds],
      );

      console.log("\nTemporary test documents cleaned up.");
    }

    await pool.end();
  }
}

await runTest();