import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import pool from "../config/database.js";

import {
  claimDocumentForProcessing,
  completeDocumentProcessing,
  failDocumentProcessing,
} from "../modules/documents/document.repository.js";

// Existing development user ID.
const TEST_USER_ID =
  process.argv[2] ?? "cb943397-5744-4545-af04-f98c334db72c";

// Track temporary documents so they can be deleted afterward.
const testDocumentIds: string[] = [];

/**
 * Creates a temporary document for lease testing.
 */
async function createTestDocument(
  testName: string,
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
        processing_status
      )
      VALUES (
        $1,
        $2,
        $3,
        'text/plain',
        1,
        'uploaded',
        'pending'
      )
      RETURNING id
    `,
    [
      TEST_USER_ID,
      `${testName}.txt`,
      `${uniqueId}.txt`,
    ],
  );

  const documentId = result.rows[0].id;

  testDocumentIds.push(documentId);

  return documentId;
}

/**
 * Simulates an expired processing lease.
 *
 * We move the timestamp backward by 11 minutes instead
 * of waiting for the actual 10-minute lease to expire.
 */
async function expireLease(
  documentId: string,
): Promise<void> {
  await pool.query(
    `
      UPDATE documents
      SET processing_started_at =
        NOW() - INTERVAL '11 minutes'
      WHERE id = $1
        AND processing_status = 'processing'
    `,
    [documentId],
  );
}

/**
 * Test 1: Normal document claim.
 */
async function testNormalClaim(): Promise<void> {
  console.log("\nTest 1: Normal document claim");

  const documentId = await createTestDocument(
    "lease-normal",
  );

  const token = await claimDocumentForProcessing(
    documentId,
  );

  assert.ok(token, "Worker should receive a token");

  console.log("token", token);
  console.log("PASS: Worker successfully claimed document");
}

/**
 * Test 2: Two workers claim the same document.
 */
async function testConcurrentClaim(): Promise<void> {
  console.log("\nTest 2: Concurrent document claim");

  const documentId = await createTestDocument(
    "lease-concurrent",
  );

  const [workerAToken, workerBToken] =
    await Promise.all([
      claimDocumentForProcessing(documentId),
      claimDocumentForProcessing(documentId),
    ]);

  const successfulClaims = [
    workerAToken,
    workerBToken,
  ].filter(Boolean);

  assert.equal(
    successfulClaims.length,
    1,
    "Exactly one worker should claim the document",
  );

  console.log("worker A token", workerAToken);
  console.log("worker B token", workerBToken);
  console.log("PASS: Only one worker received a token");
}

/**
 * Test 3: Recover an expired processing lease.
 */
async function testExpiredLeaseRecovery(): Promise<void> {
  console.log("\nTest 3: Expired lease recovery");

  const documentId = await createTestDocument(
    "lease-expired",
  );

  const workerAToken =
    await claimDocumentForProcessing(documentId);

  assert.ok(workerAToken);

  await expireLease(documentId);

  const workerBToken =
    await claimDocumentForProcessing(documentId);

  assert.ok(
    workerBToken,
    "Another worker should claim the expired document",
  );

  assert.notEqual(
    workerAToken,
    workerBToken,
    "New worker should receive a different token",
  );

  console.log("PASS: New worker recovered the expired lease");
}

/**
 * Test 4: Old worker cannot complete after losing its lease.
 */
async function testOldWorkerCompletion(): Promise<void> {
  console.log("\nTest 4: Old worker completion protection");

  const documentId = await createTestDocument(
    "lease-old-completion",
  );

  const workerAToken =
    await claimDocumentForProcessing(documentId);

  assert.ok(workerAToken);

  await expireLease(documentId);

  const workerBToken =
    await claimDocumentForProcessing(documentId);

  assert.ok(workerBToken);

  const oldWorkerResult =
    await completeDocumentProcessing(
      documentId,
      workerAToken,
    );

  assert.equal(
    oldWorkerResult,
    false,
    "Old worker must not complete the document",
  );

  const newWorkerResult =
    await completeDocumentProcessing(
      documentId,
      workerBToken,
    );

  assert.equal(
    newWorkerResult,
    true,
    "Current worker should complete the document",
  );

  console.log('old worker result:',oldWorkerResult );
  console.log('new worker result:',newWorkerResult );
  console.log("PASS: Old worker rejected; current worker completed");
}

/**
 * Test 5: Old worker cannot fail after losing its lease.
 */
async function testOldWorkerFailure(): Promise<void> {
  console.log("\nTest 5: Old worker failure protection");

  const documentId = await createTestDocument(
    "lease-old-failure",
  );

  const workerAToken =
    await claimDocumentForProcessing(documentId);

  assert.ok(workerAToken);

  await expireLease(documentId);

  const workerBToken =
    await claimDocumentForProcessing(documentId);

  assert.ok(workerBToken);

  const oldWorkerResult =
    await failDocumentProcessing(
      documentId,
      workerAToken,
      "Old worker failure",
    );

  assert.equal(
    oldWorkerResult,
    false,
    "Old worker must not fail the document",
  );

  const newWorkerResult =
    await failDocumentProcessing(
      documentId,
      workerBToken,
      "Test failure from current worker",
    );

  assert.equal(
    newWorkerResult,
    true,
    "Current worker should be able to fail the document",
  );

   console.log('old worker result:',oldWorkerResult );
  console.log('new worker result:',newWorkerResult );
  console.log("PASS: Old worker rejected; current worker updated status");
}

/**
 * Run all lease tests.
 */
async function runLeaseTests(): Promise<void> {
  try {
    console.log("Starting document processing lease tests...");

    await testNormalClaim();
    await testConcurrentClaim();
    await testExpiredLeaseRecovery();
    await testOldWorkerCompletion();
    await testOldWorkerFailure();

    console.log("\nAll document processing lease tests passed!");
  } catch (error) {
    console.error("\nDocument processing lease tests failed:");
    console.error(error);

    process.exitCode = 1;
  } finally {
    // Delete only documents created by this test script.
    if (testDocumentIds.length > 0) {
      await pool.query(
        `
          DELETE FROM documents
          WHERE id = ANY($1::UUID[])
        `,
        [testDocumentIds],
      );

      console.log("Temporary test documents cleaned up.");
    }

    await pool.end();
  }
}

await runLeaseTests();