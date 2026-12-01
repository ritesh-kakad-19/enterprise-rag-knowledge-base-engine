import assert from "node:assert/strict";

import { buildRagPrompt } from "../modules/rag/rag-prompt.service.js";

/**
 * Test 1: Prompt should contain the user's question.
 */
const prompt = buildRagPrompt(
  "How many annual leave days are provided?",
  `[Source 1]
Content: "Employees receive 20 days of annual leave."`,
);

assert.ok(
  prompt.systemInstruction.includes("Do not invent facts"),
  "System instruction should prevent invented facts",
);

assert.ok(
  prompt.userPrompt.includes("How many annual leave days are provided?"),
  "User prompt should contain the question",
);

assert.ok(
  prompt.userPrompt.includes("[Source 1]"),
  "User prompt should contain retrieved context",
);

/**
 * Test 2: Empty query should be rejected.
 */
assert.throws(
  () => buildRagPrompt("", "Some context"),
  /RAG query cannot be empty/,
);

/**
 * Test 3: Empty context should be handled.
 */
const emptyContextPrompt = buildRagPrompt(
  "What is the leave policy?",
  "",
);

assert.ok(
  emptyContextPrompt.userPrompt.includes(
    "No relevant document context was found.",
  ),
  "Prompt should handle empty context",
);

console.log("RAG prompt tests passed");