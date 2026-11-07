import { Router } from 'express';

import { isDbConnected } from '../db.js';
import { quranStats } from '../lib/quranStats.js';

const router = Router();

/**
 * GET /api/quran-stats
 * → `{ words, distinctWords, roots, rootWords: { [compactRoot]: count } }`
 *
 * Totals the Vocab screens measure the learner's progress against.
 */
router.get('/', async (_req, res, next) => {
  try {
    if (!isDbConnected()) {
      res.status(503).json({ error: 'Database not connected' });
      return;
    }
    const stats = await quranStats();
    res.set('Cache-Control', 'public, max-age=86400');
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

export default router;
