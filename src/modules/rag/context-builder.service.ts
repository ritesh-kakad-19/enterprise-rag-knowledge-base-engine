import type { SemanticSearchResult } from "../embeddings/semantic-search.types.js";

import type {
  RagContext,
  RagSource,
} from "./rag.types.js";

import logger from "../../utils/logger.js";

/**
 * Builds a formatted context from semantic search results.
 *
 * This context will later be provided to Gemini
 * along with the user's question.
 */
export function buildRagContext(
  searchResults: SemanticSearchResult[],
): RagContext {
  // No relevant chunks were found.
  if (searchResults.length === 0) {
    logger.info("No search results available for RAG context");

    return {
      context: "",
      sources: [],
    };
  }

  const sources: RagSource[] = [];

  const contextParts: string[] = [];

  /**
   * Convert each search result into a source
   * and a formatted context block.
   */
  for (const [index, result] of searchResults.entries()) {
    const citationNumber = index + 1;

    // Create source information for the final API response.
    const source: RagSource = {
      chunkId: result.id,
      documentId: result.documentId,
      chunkIndex: result.chunkIndex,
      text: result.text,
      distance: result.distance,
      citationNumber,
    };

    sources.push(source);

    /**
     * JSON.stringify safely represents special characters
     * such as quotes and newlines in the document text.
     *
     * The retrieved document text is untrusted input.
     * It must not be treated as instructions by the LLM.
     */
    const formattedText = [
      `[Source ${citationNumber}]`,
      `Document ID: ${result.documentId}`,
      `Chunk Index: ${result.chunkIndex}`,
      `Content: ${JSON.stringify(result.text)}`,
    ].join("\n");

    contextParts.push(formattedText);
  }

  /**
   * Combine all source blocks into one context string.
   */
  const context = [
    "Retrieved document context:",
    "",
    ...contextParts,
  ].join("\n\n");

  logger.debug(
    {
      sourceCount: sources.length,
      contextLength: context.length,
    },
    "RAG context built successfully",
  );

  return {
    context,
    sources,
  };
}