import { generateEmbeddings } from "./embedding.service.js";
import { validateEmbeddingVector } from "./vector.utils.js";
import { env } from "../../config/env.js";
import logger from "../../utils/logger.js";

import type { GeneratedEmbedding } from "./embedding.types.js";

/**
 * Generates an embedding vector for a user's question.
 *
 * This embedding will later be used by the semantic
 * search repository to retrieve relevant document chunks.
 *
 * Task type:
 * RETRIEVAL_QUERY
 */
export async function generateQueryEmbedding(
  query: string,
): Promise<GeneratedEmbedding> {
  // Validate the query at runtime.
  if (typeof query !== "string" || query.trim().length === 0) {
    throw new Error("Query must not be empty.");
  }

  // Remove unnecessary whitespace from the question.
  const normalizedQuery = query.trim();

  try {
    logger.info(
      {
        queryLength: normalizedQuery.length,
      },
      "Generating query embedding",
    );

    // Generate embedding using Gemini.
    // RETRIEVAL_QUERY is specifically intended for search queries.
    const result = await generateEmbeddings(
      [normalizedQuery],
      "RETRIEVAL_QUERY",
    );

    // Extract the first embedding.
    const embedding = result.embeddings[0];

    if (!embedding) {
      throw new Error("Gemini did not return a query embedding.");
    }

    // Validate dimensions and vector values.
    validateEmbeddingVector(
      embedding.values,
      env.GEMINI_EMBEDDING_DIMENSIONS,
    );

    logger.info(
      {
        dimensions: embedding.dimensions,
      },
      "Query embedding generated successfully",
    );

    return embedding;
  } catch (error) {
    logger.error(
      {
        error,
      },
      "Failed to generate query embedding",
    );

    throw error;
  }
}