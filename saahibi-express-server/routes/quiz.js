import { Router } from 'express';

import { isDbConnected } from '../db.js';
import { buildPractice, lessonItems, PRACTICE_LENGTH } from '../lib/quizService.js';
import { getRuleByKey } from '../lib/ruleCatalog.js';

const router = Router();

const MAX_LIST = 3000;

function stringList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .slice(0, MAX_LIST);
}

function requireDb(res) {
  if (isDbConnected()) return true;
  res.status(503).json({ error: 'Database not connected' });
  return false;
}

/**
 * GET /api/quiz/lesson/:ruleKey
 * → `{ ruleKey, items: { [phraseRef]: item }, pending, missing }`
 *
 * Covers the lesson's shown cards and its reserve. `pending` means items are
 * still being generated in the background; the app refetches later.
 */
router.get('/lesson/:ruleKey', async (req, res, next) => {
  try {
    if (!requireDb(res)) return;
    const { ruleKey } = req.params;
    if (!getRuleByKey(ruleKey)) {
      res.status(404).json({ error: `Unknown rule: ${ruleKey}` });
      return;
    }
    const result = await lessonItems(ruleKey);
    res.set('Cache-Control', 'no-store');
    res.json({ ruleKey, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/quiz/practice
 * body: { completedRules[], knownRoots[], knownLemmas[], weak: { roots[], structures[],
 *         rules[] }, seenRefs[], recentIds[] }
 * → `{ questions: [{ kind: 'weak'|'review'|'new'|'cross', type, item }] }`
 */
router.post('/practice', async (req, res, next) => {
  try {
    if (!requireDb(res)) return;
    const body = req.body ?? {};
    const weak = body.weak ?? {};
    const session = await buildPractice({
      completedRules: stringList(body.completedRules),
      knownRoots: stringList(body.knownRoots),
      knownLemmas: stringList(body.knownLemmas),
      weak: {
        roots: stringList(weak.roots),
        structures: stringList(weak.structures),
        rules: stringList(weak.rules),
      },
      seenRefs: stringList(body.seenRefs),
      recentIds: stringList(body.recentIds),
    });
    res.set('Cache-Control', 'no-store');
    res.json({ ...session, length: PRACTICE_LENGTH });
  } catch (err) {
    next(err);
  }
});

export default router;
