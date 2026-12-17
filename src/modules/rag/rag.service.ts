import logger from "../../utils/logger.js";
import { ApiError } from "../../utils/ApiError.js";

import { semanticSearch } from "../embeddings/semantic-search.service.js";

import { buildRagContext } from "./context-builder.service.js";
import { buildRagPrompt } from "./rag-prompt.service.js";
import { generateRagAnswer } from "./rag-generation.service.js";
import { buildRagResponse } from "./rag-citation.service.js";

import type {
  RagInput,
  RagResponse,
} from "./rag.types.js";

/**
 * Executes the complete RAG pipeline.
 *
 * Flow:
 * User question
 *   -> Semantic search
 *   -> Context building
 *   -> Prompt building
 *   -> Gemini answer generation
 *   -> Citation validation
 *   -> Final response
 */
export async function generateRagResponse(
  input: RagInput,
): Promise<RagResponse> {
  const query = input.query.trim();

  // Validate the user question.
  if (!query) {
    throw new ApiError(
      400,
      "RAG query cannot be empty",
    );
  }

  logger.info(
    {
      queryLength: query.length,
      topK: input.topK,
      documentId: input.documentId,
    },
    "Starting RAG pipeline",
  );

  try {
    /**
     * Step 1:
     * Retrieve relevant document chunks.
     *
     * This internally generates the query embedding
     * and performs vector similarity search.
     */
    const searchResults = await semanticSearch({
      userId: input.userId,
      query,
      topK: input.topK,
      documentId: input.documentId,
    });

    logger.info(
      {
        retrievedChunkCount: searchResults.length,
      },
      "RAG semantic search completed",
    );

    /**
     * Step 2:
     * If no relevant chunks are found, do not call Gemini.
     *
     * This avoids unnecessary API usage and prevents
     * Gemini from answering without document context.
     */
    if (searchResults.length === 0) {
      logger.info(
        "No relevant chunks found; returning empty-source response",
      );

      return {
        answer:
          "I couldn't find relevant information in the available documents to answer your question.",
        sources: [],
      };
    }

    /**
     * Step 3:
     * Build formatted context and source metadata.
     */
    const ragContext = buildRagContext(searchResults);

    /**
     * Step 4:
     * Build the system instruction and user prompt.
     */
    const prompt = buildRagPrompt(
      query,
      ragContext.context,
    );

    /**
     * Step 5:
     * Generate the answer using Gemini.
     */
    const generatedAnswer = await generateRagAnswer(prompt);

    /**
     * Step 6:
     * Validate citations and attach the matching sources.
     */
    const finalResponse = buildRagResponse(
      generatedAnswer,
      ragContext.sources,
    );

    logger.info(
      {
        answerLength: finalResponse.answer.length,
        citedSourceCount: finalResponse.sources.length,
      },
      "RAG pipeline completed successfully",
    );

    /**
     * Step 7:
     * Return the final structured response.
     */
    return finalResponse;
  } catch (error) {
    logger.error(
      {
        err: error,
      },
      "RAG pipeline failed",
    );

    // Preserve errors already handled by our application.
    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(
      500,
      "Failed to execute RAG pipeline",
    );
  }
}