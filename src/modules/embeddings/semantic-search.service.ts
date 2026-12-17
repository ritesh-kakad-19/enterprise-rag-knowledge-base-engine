import { generateQueryEmbedding } from "./query-embedding.service.js";
import { searchSimilarChunks } from "./semantic-search.repository.js";

import type {
  SemanticSearchInput,
  SemanticSearchResult,
} from "./semantic-search.types.js";

import logger from "../../utils/logger.js";

/**
 * Performs semantic search using a user's question.
 *
 * Workflow:
 * 1. Validate the query.
 * 2. Generate query embedding.
 * 3. Search PostgreSQL using vector similarity.
 * 4. Return relevant document chunks.
 *
 * This service connects the query embedding service
 * with the PostgreSQL search repository.
 */
export async function semanticSearch(
  input: SemanticSearchInput,
): Promise<SemanticSearchResult[]> {
  // Validate the user query.
  if (
    typeof input.query !== "string" ||
    input.query.trim().length === 0
  ) {
    throw new Error("Search query must not be empty.");
  }

  const query = input.query.trim();

  try {
    logger.info(
      {
        queryLength: query.length,
        topK: input.topK,
        documentId: input.documentId,
      },
      "Starting semantic search",
    );

    // Step 1: Generate embedding for the user's question.
    const queryEmbedding = await generateQueryEmbedding(query);

    // Step 2: Search PostgreSQL using the query embedding.
    const results = await searchSimilarChunks({
      queryEmbedding: queryEmbedding.values,
      userId: input.userId,
      topK: input.topK,
      documentId: input.documentId,
    });

    logger.info(
      {
        resultCount: results.length,
      },
      "Semantic search completed successfully",
    );

    // Step 3: Return retrieved document chunks.
    return results;
  } catch (error) {
    logger.error(
      {
        error,
      },
      "Semantic search failed",
    );

    throw error;
  }
}