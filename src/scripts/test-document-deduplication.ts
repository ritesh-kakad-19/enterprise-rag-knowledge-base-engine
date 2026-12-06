import {
  findExistingDocumentByContentHash,
} from "../modules/documents/document.repository.js";

// Replace these values with actual values from your database.
const userId = "cb943397-5744-4545-af04-f98c334db72c";
const contentHash = "1fb29aadbff8f8d7f922e0646073a628dc68533edc6cb164b091c489193329e4";
const newDocumentId = "36bf3790-1053-4880-a8e5-45e0b132037f";

async function testDocumentDeduplication(): Promise<void> {
  try {
    console.log("Checking for duplicate document...");

    const existingDocument =
      await findExistingDocumentByContentHash(
        userId,
        contentHash,
        newDocumentId,
      );

    if (!existingDocument) {
      console.log("No duplicate document found.");
      return;
    }

    console.log("\nExisting document found:");

    console.log({
      id: existingDocument.id,
      filename: existingDocument.original_filename,
      processingStatus: existingDocument.processing_status,
      contentHash: existingDocument.content_hash,
    });

    console.log("\nDocument deduplication test passed.");
  } catch (error: unknown) {
    console.error("Document deduplication test failed:", error);
    process.exitCode = 1;
  }
}

void testDocumentDeduplication();