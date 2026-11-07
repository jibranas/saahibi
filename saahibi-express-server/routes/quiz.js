import { Router } from 'express';

import { isDbConnected } from '../db.js';
import { buildPractice, lessonItems, PRACTICE_LENGTH } from '../lib/quizService.js';
import { getRuleByKey } from '../lib/ruleCatalog.js';

const router = Router();

const MAX_LIST = 3000;
const MAX_KNOWN_ROOTS = 300;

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
 * GET /api/quiz/lesson/:ruleKey?done=key1,key2&known=root1,root2
 * → `{ ruleKey, items: { [phraseRef]: item }, pending, missing }`
 *
 * Covers the lesson's shown cards and its reserve. `pending` means items are
 * still being generated in the background; the app refetches later. `done`
 * lists the learner's finished lessons, for grammar questions from them;
 * `known` the roots in their Vocab, so earlier-lesson words favour new forms
 * of those roots.
 */
router.get('/lesson/:ruleKey', async (req, res, next) => {
  try {
    if (!requireDb(res)) return;
    const { ruleKey } = req.params;
    if (!getRuleByKey(ruleKey)) {
      res.status(404).json({ error: `Unknown rule: ${ruleKey}` });
      return;
    }
    const done = stringList(String(req.query.done ?? '').split(',')).filter((key) =>
      getRuleByKey(key)
    );
    const knownRoots = stringList(String(req.query.known ?? '').split(',')).slice(
      0,
      MAX_KNOWN_ROOTS
    );
    const result = await lessonItems(ruleKey, done, { knownRoots });
    res.set('Cache-Control', 'no-store');
    res.json({ ruleKey, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/quiz/practice
 * body: { completedRules[], knownRoots[], weak: { roots[], structures[],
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
