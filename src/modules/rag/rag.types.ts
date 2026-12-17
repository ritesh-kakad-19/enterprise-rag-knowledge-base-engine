import type { SemanticSearchResult } from "../embeddings/semantic-search.types.js";

/**
 * Input received by the RAG pipeline.
 */
export interface RagInput {

  /**
   * Authenticated user's ID.
   */
  userId: string;
  
  /**
   * User's question.
   */
  query: string;

  /**
   * Number of chunks to retrieve.
   * If not provided, semantic search uses its configured default.
   */
  topK?: number;

  /**
   * Optional document filter.
   * If provided, search only within this document.
   */
  documentId?: string;
}

/**
 * A source used to generate the answer.
 *
 * This contains the information needed to identify
 * which document chunk supports the answer.
 */
export interface RagSource {
  /**
   * Unique ID of the stored chunk.
   */
  chunkId: string;

  /**
   * ID of the document containing this chunk.
   */
  documentId: string;

  /**
   * Position of the chunk inside its document.
   */
  chunkIndex: number;

  /**
   * Original text retrieved from the document.
   */
  text: string;

  /**
   * Similarity distance returned by semantic search.
   */
  distance: number;

  /**
   * Citation number used in the answer.
   *
   * Example: 1 means [1] in the generated answer.
   */
  citationNumber: number;
}

/**
 * Final response returned by the RAG pipeline.
 */
export interface RagResponse {
  /**
   * The answer generated from the retrieved context.
   */
  answer: string;

  /**
   * Sources used to generate the answer.
   */
  sources: RagSource[];
}


/**
 * Result produced by the RAG context builder.
 */
export interface RagContext {
  /**
   * Formatted retrieved text that will be provided to the LLM.
   */
  context: string;

  /**
   * Source information used for citations.
   */
  sources: RagSource[];
}


/**
 * Prompt prepared for the LLM.
 */
export interface RagPrompt {
  /**
   * Instructions that define how the LLM should behave.
   */
  systemInstruction: string;

  /**
   * User question and retrieved context.
   */
  userPrompt: string;
}