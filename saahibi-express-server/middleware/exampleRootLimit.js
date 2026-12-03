import { featuredRootsFor } from '../data/curriculum/featuredRoots.js';
import {
  ensureMorphologyStore,
  isMorphologyStoreReady,
  surahSegments,
} from '../lib/morphologyStore.js';
import { foldRoot } from '../lib/rootIndex.js';
import { ruleKeyFromRequest } from '../lib/ruleCatalog.js';

/**
 * Caps every lesson at `MAX_ROOTS` distinct roots.
 *
 * Cards are grouped by the root of their first content word (falling back to
 * the lemma, then the surface text, and to `particleKey` for particle cards).
 * All variants of one root — e.g. شَهِيدٌ / شَهِيدًا / شَهِيدٍ — share a group
 * and count once, up to `MAX_PER_ROOT` cards. Everything past the cap is
 * returned as `reserve` (and `reservePatterns` for pattern lessons), up to
 * `MAX_RESERVE_ROOTS` more roots: what the inline quiz brings in when a
 * learner needs more practice. Cards past both caps are dropped.
 *
 * A lesson's featured roots (`data/curriculum/featuredRoots.js`) are moved to
 * the front before the cap, so the roots shared across lessons always make it.
 *
 * Mounted between the cache and the visibility filter so hidden cards never
 * count toward the cap and the cached body is the capped one. `?includeHidden=1`
 * (the admin panel) and `?allRoots=1` skip the cap.
 */

export const MAX_ROOTS = 10;
export const MAX_PER_ROOT = 3;
export const MAX_RESERVE_ROOTS = 10;

/** Per-lesson overrides of the caps above. */
const LESSON_LIMITS = {
  'single-word-ism': { maxRoots: 5, maxPerRoot: 1 },
  'single-word-fil': { maxRoots: 5, maxPerRoot: 1 },
  'single-word-harf': { maxRoots: Number.POSITIVE_INFINITY },
  'ayahs-with-vpn': { maxRoots: 5, maxPerRoot: 1 },
  'tanween-irab': { maxRoots: 5 },
  'dual-nouns-intro': { maxRoots: 5 },
};

const ROOT_POS = new Set(['N', 'ADJ', 'V', 'PN']);

function shouldProcess(req, res, body) {
  if (res.statusCode < 200 || res.statusCode >= 300) return false;
  if (!body || typeof body !== 'object') return false;
  const flag = req.query?.includeHidden ?? req.query?.allRoots;
  if (flag === '1' || flag === 'true') return false;
  return Array.isArray(body.examples) || Array.isArray(body.patterns);
}

function refsOf(example, pattern) {
  if (example?.surahId != null && example?.ayahNo != null) {
    const refs = (Array.isArray(example.words) ? example.words : [])
      .map((w) => w?.wordNo)
      .filter((n) => n != null)
      .map((wordNo) => ({
        surahId: Number(example.surahId),
        ayahNo: Number(example.ayahNo),
        wordNo: Number(wordNo),
      }));
    if (refs.length > 0) return refs;
  }
  if (pattern && typeof pattern === 'object') {
    const refs = [];
    for (const side of Object.values(pattern)) {
      if (!side || typeof side !== 'object' || Array.isArray(side)) continue;
      if (side.surahId == null || side.ayahNo == null || side.wordNo == null) continue;
      refs.push({
        surahId: Number(side.surahId),
        ayahNo: Number(side.ayahNo),
        wordNo: Number(side.wordNo),
      });
    }
    if (refs.length > 0) return refs;
  }
  return null;
}

function wordSegments({ surahId, ayahNo, wordNo }) {
  return surahSegments(surahId).filter(
    (s) => Number(s.AyahNo) === ayahNo && Number(s.WordNo) === wordNo
  );
}

/** Group key for a card plus the lemma of its rooted word, if any. */
function rootInfoOf(example, pattern) {
  if (example?.particleKey) return { key: `particle:${example.particleKey}`, lemma: null };
  const refs = refsOf(example, pattern);
  if (!refs) return { key: null, lemma: null };

  let lemma = null;
  let text = null;
  for (const ref of refs) {
    const segments = wordSegments(ref);
    const rooted = segments.find(
      (s) => s.Root && String(s.Root).trim() && ROOT_POS.has(String(s.PartOfSpeech))
    );
    if (rooted) {
      return {
        key: `root:${String(rooted.Root).replace(/\s/g, '')}`,
        root: String(rooted.Root),
        lemma: rooted.Lemma ?? null,
      };
    }
    if (!lemma) lemma = segments.find((s) => s.Lemma)?.Lemma ?? null;
    if (!text) text = segments.map((s) => s.Text ?? '').join('') || null;
  }
  if (lemma) return { key: `lemma:${lemma}`, lemma };
  return { key: text ? `text:${text}` : null, lemma: null };
}

/** Group key for a card, or null for cards with no Quran location. */
export function rootKeyOf(example, pattern) {
  return rootInfoOf(example, pattern).key;
}

/**
 * Card indices with featured roots first (in `featured` order, preferred
 * lemma first within a root); every other card keeps its relative order.
 * Cards that report `attestedCases` (how many i'rab states the word has in
 * the Quran) sort by that first, so featured roots only break ties.
 */
function featuredOrder(infos, featured, examples) {
  const order = infos.map((_, i) => i);
  const completeness = (i) => -(examples?.[i]?.attestedCases ?? 0);
  if (!featured?.length) {
    return order.sort((a, b) => completeness(a) - completeness(b) || a - b);
  }

  const rank = new Map();
  featured.forEach((entry, i) => {
    const key = foldRoot(entry.root);
    if (!rank.has(key)) rank.set(key, { index: i, lemma: entry.lemma ? foldRoot(entry.lemma) : null });
  });

  const score = (info) => {
    const hit = info.root ? rank.get(foldRoot(info.root)) : null;
    if (!hit) return [Number.POSITIVE_INFINITY, 0];
    const preferred = hit.lemma && info.lemma && foldRoot(info.lemma) === hit.lemma;
    return [hit.index, hit.lemma && !preferred ? 1 : 0];
  };
  const scores = infos.map(score);
  return order.sort((a, b) => {
    const [x, y] = [scores[a], scores[b]];
    return completeness(a) - completeness(b) || x[0] - y[0] || x[1] - y[1] || a - b;
  });
}

/**
 * Synthetic case forms (`noQuranExample`, no ayah) have no ref to group by.
 * Give each the group of a Quran-attested card with the same lemma, so a
 * word's Marfu/Mansub/Majrur set counts, moves and is capped as one.
 */
function groupSyntheticCards(infos, examples) {
  if (!examples) return;
  const byLemma = new Map();
  infos.forEach((info, i) => {
    const lemma = examples[i]?.lemma;
    if (info.key && lemma && !examples[i].noQuranExample && !byLemma.has(lemma)) {
      byLemma.set(lemma, info);
    }
  });
  infos.forEach((info, i) => {
    const example = examples[i];
    if (info.key || !example?.noQuranExample || !example.lemma) return;
    const sibling = byLemma.get(example.lemma);
    infos[i] = sibling
      ? { key: sibling.key, root: sibling.root, lemma: sibling.lemma }
      : { key: `lemma:${example.lemma}`, lemma: example.lemma };
  });
}

export function limitByRoot(
  body,
  {
    maxRoots = MAX_ROOTS,
    maxPerRoot = MAX_PER_ROOT,
    maxReserveRoots = MAX_RESERVE_ROOTS,
    featured = [],
  } = {}
) {
  const examples = Array.isArray(body.examples) ? body.examples : null;
  const patterns = Array.isArray(body.patterns) ? body.patterns : null;
  const length = Math.max(examples?.length ?? 0, patterns?.length ?? 0);
  if (length === 0) return body;

  const kept = { examples: [], patterns: [] };
  const reserve = { examples: [], patterns: [] };
  const perRoot = new Map();
  const perReserveRoot = new Map();

  const infos = Array.from({ length }, (_, i) => rootInfoOf(examples?.[i], patterns?.[i]));
  groupSyntheticCards(infos, examples);

  for (const i of featuredOrder(infos, featured, examples)) {
    const example = examples?.[i];
    const pattern = patterns?.[i];
    const rootKey = infos[i].key;
    if (rootKey) {
      if (example) example.rootKey = rootKey;
      if (pattern) pattern.rootKey = rootKey;
    }

    let target = kept;
    if (rootKey) {
      const count = perRoot.get(rootKey);
      if (count != null && count < maxPerRoot) {
        perRoot.set(rootKey, count + 1);
      } else if (count == null && perRoot.size < maxRoots) {
        perRoot.set(rootKey, 1);
      } else if (count == null) {
        const reserved = perReserveRoot.get(rootKey) ?? 0;
        if (reserved >= maxPerRoot) continue;
        if (reserved === 0 && perReserveRoot.size >= maxReserveRoots) continue;
        perReserveRoot.set(rootKey, reserved + 1);
        target = reserve;
      } else {
        continue;
      }
    }
    if (example) target.examples.push(example);
    if (pattern) target.patterns.push(pattern);
  }

  const next = { ...body };
  if (examples) {
    next.examples = kept.examples;
    next.reserve = reserve.examples;
  }
  if (patterns) {
    next.patterns = kept.patterns;
    next.reservePatterns = reserve.patterns;
  }
  next.count = examples ? kept.examples.length : kept.patterns.length;
  next.rootCount = perRoot.size;
  return next;
}

export function exampleRootLimit(req, res, next) {
  const originalJson = res.json.bind(res);

  res.json = (body) => {
    if (!shouldProcess(req, res, body)) return originalJson(body);
    const ruleKey = ruleKeyFromRequest(req);
    const options = { featured: featuredRootsFor(ruleKey), ...LESSON_LIMITS[ruleKey] };

    if (isMorphologyStoreReady()) {
      try {
        return originalJson(limitByRoot(body, options));
      } catch (err) {
        console.warn(`[root-limit] failed: ${err?.message ?? err}`);
        return originalJson(body);
      }
    }

    ensureMorphologyStore()
      .then(() => originalJson(limitByRoot(body, options)))
      .catch((err) => {
        console.warn(`[root-limit] morphology unavailable: ${err?.message ?? err}`);
        originalJson(body);
      });
    return res;
  };

  next();
}

export default exampleRootLimit;
