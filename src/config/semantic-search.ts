import { env } from "./env.js";

/**
 * Configuration used by the semantic search module.
 *
 * TOP_K:
 * Number of relevant document chunks returned by default.
 *
 * MAX_TOP_K:
 * Maximum number of chunks a user can request.
 */
export const semanticSearchConfig = {
  topK: env.SEMANTIC_SEARCH_TOP_K,
  maxTopK: env.SEMANTIC_SEARCH_MAX_TOP_K,
} as const;