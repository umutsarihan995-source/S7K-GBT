import express from 'express';
import { voiceCatalog } from '../ai.js';
import { requireAuth } from '../auth.js';

const router = express.Router();
router.use(requireAuth);

/** Natural TTS voices available to the signed-in user (real provider catalog). */
router.get('/voice/voices', (_req, res) => {
  res.json(voiceCatalog());
});

export default router;
