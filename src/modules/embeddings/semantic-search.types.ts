/**
 * Input provided to the semantic search service.
 */
export interface SemanticSearchInput {

  /**
   * Authenticated user's ID.
   */
  userId: string;
  
  /**
   * User's natural language question.
   */
  query: string;

  /**
   * Number of relevant chunks to retrieve.
   * If not provided, the default TOP_K will be used.
   */
  topK?: number;

  /**
   * Optional document ID to restrict search to one document.
   */
  documentId?: string;
}

/**
 * Represents a chunk retrieved from PostgreSQL
 * using vector similarity search.
 */
export interface SemanticSearchResult {
  /**
   * Unique ID of the stored chunk.
   */
  id: string;

  /**
   * ID of the document containing this chunk.
   */
  documentId: string;

  /**
   * Position of the chunk inside the document.
   */
  chunkIndex: number;

  /**
   * Actual text content of the chunk.
   */
  text: string;

  /**
   * Cosine distance between the query vector
   * and the stored chunk vector.
   *
   * Lower distance means greater similarity.
   */
  distance: number;

  /**
   * Embedding model used to generate the vector.
   */
  embeddingModel: string;
}