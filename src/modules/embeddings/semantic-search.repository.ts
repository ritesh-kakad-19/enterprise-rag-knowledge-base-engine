import pool from "../../config/database.js";
import logger from "../../utils/logger.js";
import { semanticSearchConfig } from "../../config/semantic-search.js";

import {
  toPgVectorLiteral,
  validateEmbeddingVector,
} from "./vector.utils.js";

import type {
  SemanticSearchResult,
} from "./semantic-search.types.js";

/**
 * Input required to search similar document chunks.
 */
export interface VectorSearchInput {
  queryEmbedding: number[];

   /**
   * Authenticated user's ID.
   */
  userId: string;

  /**
   * Number of chunks to retrieve.
   */
  topK?: number;

  /**
   * Optional document ID to restrict the search.
   */
  documentId?: string;
}

/**
 * Database row returned by PostgreSQL.
 *
 * PostgreSQL column names are mapped using SQL aliases.
 */
interface SemanticSearchRow {
  id: string;
  document_id: string;
  chunk_index: number;
  text: string;
  distance: string | number;
  embedding_model: string;
}

/**
 * Searches PostgreSQL for document chunks
 * whose embeddings are most similar to the query embedding.
 *
 * This function only performs database retrieval.
 * It does not generate embeddings or call Gemini.
 */
export async function searchSimilarChunks(
  input: VectorSearchInput,
): Promise<SemanticSearchResult[]> {
  const topK = input.topK ?? semanticSearchConfig.topK;

  // Validate the requested number of results.
  if (
    !Number.isInteger(topK) ||
    topK < 1 ||
    topK > semanticSearchConfig.maxTopK
  ) {
    throw new Error(
      `topK must be an integer between 1 and ${semanticSearchConfig.maxTopK}.`,
    );
  }

  // Validate the query vector dimensions and values.
  validateEmbeddingVector(input.queryEmbedding);

  // Convert the JavaScript array into pgvector format.
  const queryVector = toPgVectorLiteral(input.queryEmbedding);

  const query = `
  SELECT
    dc.id,
    dc.document_id,
    dc.chunk_index,
    dc.chunk_text AS text,
    dc.embedding_model,
    dc.embedding <=> $1::vector AS distance
  FROM document_chunks dc
  INNER JOIN documents d
    ON d.id = dc.document_id
  WHERE
    d.user_id = $3::uuid
    AND d.processing_status = 'completed'
    AND ($4::uuid IS NULL OR dc.document_id = $4::uuid)
  ORDER BY dc.embedding <=> $1::vector ASC
  LIMIT $2;
`;

  try {
    const result = await pool.query<SemanticSearchRow>(query, [
      queryVector,
      topK,
      input.userId,
      input.documentId ?? null,
    ]);

    // Convert database rows into our application response type.
    return result.rows.map((row) => {
      const distance = Number(row.distance);

      if (!Number.isFinite(distance)) {
        throw new Error(
          "PostgreSQL returned an invalid cosine distance.",
        );
      }

      return {
        id: row.id,
        documentId: row.document_id,
        chunkIndex: row.chunk_index,
        text: row.text,
        distance,
        embeddingModel: row.embedding_model,
      };
    });
  } catch (error) {
    logger.error(
      {
        error,
        topK,
        documentId: input.documentId,
      },
      "Failed to search similar document chunks",
    );

    throw error;
  }
}