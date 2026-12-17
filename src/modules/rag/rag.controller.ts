import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";

import { semanticSearchConfig } from "../../config/semantic-search.js";

import { generateRagResponse } from "./rag.service.js";

import type { AuthUser } from "../../middleware/auth.middleware.js";

// Handles RAG question requests.
export const queryRag = asyncHandler(
  async (req: Request, res: Response) => {

    // Step 1: Get authenticated user.
    const authUser = res.locals.authUser as AuthUser | undefined;

    if (!authUser) {
      throw new ApiError(401, "Authentication required");
    }

    // Step 2: Extract request body.
    const {
      query,
      topK,
      documentId,
    } = req.body ?? {};

    // Step 3: Validate question.
    if (
      typeof query !== "string" ||
      query.trim().length === 0
    ) {
      throw new ApiError(400, "Please provide a valid question");
    }

    // Step 4: Validate optional topK.
    if (
      topK !== undefined &&
      (
        !Number.isInteger(topK) ||
        topK < 1 ||
        topK > semanticSearchConfig.maxTopK
      )
    ) {
      throw new ApiError(
        400,
        `topK must be between 1 and ${semanticSearchConfig.maxTopK}`,
      );
    }

    // Step 5: Validate optional document ID.
    if (documentId !== undefined) {
      const uuidPattern =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      if (
        typeof documentId !== "string" ||
        !uuidPattern.test(documentId)
      ) {
        throw new ApiError(400, "Invalid document ID");
      }
    }

    // Step 6: Execute RAG pipeline.
    const response = await generateRagResponse({
      userId: authUser.id,
      query: query.trim(),
      topK,
      documentId,
    });

    // Step 7: Return response.
    return res.status(200).json({
      success: true,
      message: "RAG response generated successfully",
      data: response,
    });
  },
);