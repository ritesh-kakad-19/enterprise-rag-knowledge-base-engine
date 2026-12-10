import type { Request, Response } from "express";

import { ApiError } from "../../utils/ApiError.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import logger from "../../utils/logger.js";

import { saveDocumentMetadata } from "./document.service.js";

import {
  findExistingDocumentByContentHash,
  copyDocumentChunks,
} from "./document.repository.js";

import { documentProcessingQueue } from "../queue/document-processing.queue.js";



import type { AuthUser } from "../../middleware/auth.middleware.js";

// Handles document upload requests.
export const uploadDocument = asyncHandler(
  async (req: Request, res: Response) => {

    // Step 1: Get the uploaded file.
    const file = req.file;

    if (!file) {
      throw new ApiError(400, "Please upload a document");
    }

    // Step 2: Get authenticated user information.
    const authUser = res.locals.authUser as AuthUser | undefined;

    if (!authUser) {
      throw new ApiError(401, "Authentication required");
    }

    // Step 3: Save document metadata and calculate SHA-256 hash.
    const document = await saveDocumentMetadata(
      file,
      authUser.id,
    );

    // Step 4: Search for another document with identical content.
    const existingDocument =
      await findExistingDocumentByContentHash(
        authUser.id,
        document.content_hash,
        document.id,
      );

    // Step 5: Handle documents that have no duplicate.
    if (!existingDocument) {

      // Add a background processing job for the new document.
      const job = await documentProcessingQueue.add(
        "process-document",
        {
          documentId: document.id,
          userId: authUser.id,
        },

        {
          // Prevent multiple active jobs for identical content.
          deduplication: {
            id: `document-content-${authUser.id}-${document.content_hash}`,
          },
        },
      );

      logger.info(
        {
          documentId: document.id,
          jobId: job.id,
          userId: authUser.id,
        },
        "New document processing job added",
      );

      return res.status(202).json({
        success: true,
        message: "Document uploaded and processing started",
        data: {
          document,
          duplicate: false,
          processing: true,
          jobId: job.id,
        },
      });
    }

    // Step 6: A document with identical content already exists.
    logger.info(
      {
        newDocumentId: document.id,
        existingDocumentId: existingDocument.id,
        existingStatus: existingDocument.processing_status,
        userId: authUser.id,
      },
      "Duplicate document content detected",
    );

    // Step 7: Decide what to do based on existing document status.
    let action: string;
    let copiedChunks = 0;

    if (
      existingDocument.processing_status === "pending" ||
      existingDocument.processing_status === "failed"
    ) {
      // Process the existing document instead of the duplicate.
      const job = await documentProcessingQueue.add(
        "process-document",
        {
          documentId: existingDocument.id,
          userId: authUser.id,
        },

        {
          // Use the same deduplication ID for identical content.
          deduplication: {
            id: `document-content-${authUser.id}-${existingDocument.content_hash}`,
          },
        },
      );

      action = "existing_document_processing_queued";

      logger.info(
        {
          existingDocumentId: existingDocument.id,
          jobId: job.id,
          status: existingDocument.processing_status,
        },
        "Existing document processing job added",
      );

    } else if (
      existingDocument.processing_status === "processing"
    ) {
      action = "waiting_for_existing_processing";

    } else {
      // Existing document is completed.
      // Reuse its chunks and embeddings without calling Gemini.
      copiedChunks = await copyDocumentChunks(
        existingDocument.id,
        document.id,
      );

      action = "existing_embeddings_reused";

      logger.info(
        {
          sourceDocumentId: existingDocument.id,
          targetDocumentId: document.id,
          copiedChunks,
        },
        "Existing document chunks and embeddings reused",
      );
    }

    // Step 8: Return duplicate upload information.
    return res.status(202).json({
      success: true,
      message: "Duplicate document content detected",
      data: {
        document,
        duplicate: true,

        existingDocument: {
          id: existingDocument.id,
          filename: existingDocument.original_filename,
          processingStatus: existingDocument.processing_status,
        },

        action,
        copiedChunks,
      },
    });
  },
);