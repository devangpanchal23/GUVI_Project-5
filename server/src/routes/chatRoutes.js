import express from 'express';
import { generateAnswer } from '../services/ragService.js';

const router = express.Router();

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

/**
 * POST /api/chat
 * Receives a user question, performs RAG retrieval, and returns a grounded answer with citations.
 */
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { question, docIds } = req.body;

    if (!question || typeof question !== 'string' || question.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: { message: 'Question is required' },
      });
    }

    const { answer, sources } = await generateAnswer(question, docIds || []);

    res.json({
      success: true,
      data: {
        answer,
        sources,
        timestamp: new Date().toISOString(),
      },
    });
  })
);

export default router;
