import { geminiClient } from "../../config/gemini.js";
import { env } from "../../config/env.js";
import logger from "../../utils/logger.js";
import { ApiError } from "../../utils/ApiError.js";

import type { RagPrompt } from "./rag.types.js";

/**
 * Generates an answer using Gemini.
 *
 * Receives a prepared RAG prompt and returns
 * the generated answer as plain text.
 */
export async function generateRagAnswer(
  prompt: RagPrompt,
): Promise<string> {
  // Validate the prompt before calling the external API.
  const systemInstruction = prompt.systemInstruction.trim();
  const userPrompt = prompt.userPrompt.trim();

  if (!systemInstruction) {
    throw new ApiError(400, "RAG system instruction cannot be empty");
  }

  if (!userPrompt) {
    throw new ApiError(400, "RAG user prompt cannot be empty");
  }

  try {
    logger.info(
      {
        model: env.GEMINI_MODEL,
        promptLength: userPrompt.length,
      },
      "Starting RAG answer generation",
    );

    const response = await geminiClient.models.generateContent({
      model: env.GEMINI_MODEL,

      // User question and retrieved context.
      contents: userPrompt,

      config: {
        // Instructions defining the model's behavior.
        systemInstruction,

       
      },
    });

    // Extract the generated text from Gemini's response.
    const answer = response.text?.trim();

    // A successful API call may still return no usable text.
    if (!answer) {
      logger.error(
        {
          model: env.GEMINI_MODEL,
        },
        "Gemini returned an empty answer",
      );

      throw new ApiError(
        502,
        "Gemini returned an empty answer",
      );
    }

    logger.info(
      {
        model: env.GEMINI_MODEL,
        answerLength: answer.length,
      },
      "RAG answer generated successfully",
    );

    return answer;
  } catch (error) {
    // Preserve application errors that we already created.
    if (error instanceof ApiError) {
      throw error;
    }

    // Log the provider error internally.
    // Do not expose raw provider details to the API user.
    logger.error(
      {
        err: error,
        model: env.GEMINI_MODEL,
      },
      "Gemini answer generation failed",
    );

    throw new ApiError(
      502,
      "Failed to generate answer using Gemini",
    );
  }
}