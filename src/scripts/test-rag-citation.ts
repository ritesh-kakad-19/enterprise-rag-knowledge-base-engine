import assert from "node:assert/strict";

import { buildRagResponse } from "../modules/rag/rag-citation.service.js";

import type { RagSource } from "../modules/rag/rag.types.js";

/**
 * Mock retrieved sources.
 *
 * These are test objects, not actual database records.
 */
const sources: RagSource[] = [
  {
    chunkId: "chunk-1",
    documentId: "document-1",
    chunkIndex: 0,
    text: "Employees receive 20 days of annual leave.",
    distance: 0.21,
    citationNumber: 1,
  },
  {
    chunkId: "chunk-2",
    documentId: "document-1",
    chunkIndex: 1,
    text: "Annual leave requires manager approval.",
    distance: 0.25,
    citationNumber: 2,
  },
];

/**
 * Test 1:
 * Valid citation should return its source.
 */
const validResult = buildRagResponse(
  "Employees receive 20 days of annual leave [1].",
  sources,
);

assert.equal(
  validResult.answer,
  "Employees receive 20 days of annual leave [1].",
);

assert.equal(validResult.sources.length, 1);

assert.equal(
  validResult.sources[0]?.citationNumber,
  1,
);

/**
 * Test 2:
 * Multiple citations should return multiple sources.
 */
const multipleCitationResult = buildRagResponse(
  "Employees receive 20 days of leave [1]. Approval is required [2].",
  sources,
);

assert.equal(multipleCitationResult.sources.length, 2);

/**
 * Test 3:
 * Repeated citations should not duplicate sources.
 */
const duplicateCitationResult = buildRagResponse(
  "Annual leave is 20 days [1]. The policy confirms this [1].",
  sources,
);

assert.equal(duplicateCitationResult.sources.length, 1);

/**
 * Test 4:
 * Invalid citation should be rejected.
 */
assert.throws(
  () =>
    buildRagResponse(
      "Employees receive 20 days of leave [5].",
      sources,
    ),
  /invalid citation/,
);

/**
 * Test 5:
 * Empty answer should be rejected.
 */
assert.throws(
  () => buildRagResponse("   ", sources),
  /empty answer/,
);

/**
 * Test 6:
 * Answer without citations should return no cited sources.
 */
const noCitationResult = buildRagResponse(
  "The available documents do not contain this information.",
  sources,
);

assert.equal(noCitationResult.sources.length, 0);

console.log("RAG citation tests passed");