import { Router } from "express";

import { authenticate } from "../../middleware/auth.middleware.js";

import { queryRag } from "./rag.controller.js";

const router = Router();

// All RAG requests require authentication.
router.post(
  "/query",
  authenticate,
  queryRag,
);

export default router;