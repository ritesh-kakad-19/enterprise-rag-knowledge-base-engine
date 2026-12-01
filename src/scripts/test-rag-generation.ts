import assert from "node:assert/strict";

import { buildRagPrompt } from "../modules/rag/rag-prompt.service.js";
import { generateRagAnswer } from "../modules/rag/rag-generation.service.js";

/**
 * Test the complete prompt-to-Gemini generation flow.
 *
 * This test uses the real Gemini API and requires
 * a valid GEMINI_API_KEY in the environment.
 */

const query = "How many annual leave days do employees receive?";

const context = `
[Source 1]
Document ID: test-document
Chunk Index: 0
Content: "Employees receive 20 days of annual leave."
`.trim();

// Build the prompt using Part 11.3.
const prompt = buildRagPrompt(query, context);

// Generate the answer using Gemini.
const answer = await generateRagAnswer(prompt);

// Validate the result.
assert.ok(
  typeof answer === "string",
  "Generated answer should be a string",
);

assert.ok(
  answer.trim().length > 0,
  "Generated answer should not be empty",
);

console.log("\n========== RAG GENERATION TEST ==========\n");

console.log("Question:");
console.log(query);

console.log("\nGenerated Answer:");
console.log(answer);

console.log("\nRAG generation test passed");