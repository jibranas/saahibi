import { RULES } from './ruleCatalog.js';
import { allSegments, ensureMorphologyStore } from './morphologyStore.js';
import { grammarFromSegments, wordFeatures } from './quizGrammar.js';
import { ensureCorpus, getWordText, normalizeArabic } from './quranCorpus.js';

/**
 * Finds Quran words a learner was never shown but can decode by combining
 * what separate lessons taught: a root they know, plus features from at least
 * two different finished lessons (e.g. س-ل-م + plural + ال → الْمُسْلِمُونَ).
 *
 * `case` is on almost every noun, so it must be known but never counts toward
 * the "two lessons" requirement.
 */

const CORE_FEATURE = 'case';

let wordIndex = null;

/** Every rooted noun in the Quran with its features, built once. */
async function ensureWordIndex() {
  if (wordIndex) return wordIndex;
  await Promise.all([ensureMorphologyStore(), ensureCorpus()]);
  const index = [];
  let current = null;
  let segments = [];
  const flush = () => {
    if (!current || segments.length === 0) return;
    const grammar = grammarFromSegments(segments);
    if (grammar?.root && grammar.partOfSpeech === 'N') {
      const features = wordFeatures(grammar);
      const salient = features.filter((f) => f !== CORE_FEATURE);
      if (salient.length >= 2) {
        index.push({ ...current, root: grammar.root, features, salient });
      }
    }
  };
  for (const s of allSegments()) {
    const surahId = Number(s.SurahId);
    const ayahNo = Number(s.AyahNo);
    const wordNo = Number(s.WordNo);
    if (
      !current ||
      current.surahId !== surahId ||
      current.ayahNo !== ayahNo ||
      current.wordNo !== wordNo
    ) {
      flush();
      current = { surahId, ayahNo, wordNo };
      segments = [];
    }
    segments.push(s);
  }
  flush();
  wordIndex = index;
  console.log(`[cross] indexed ${index.length} multi-feature nouns`);
  return wordIndex;
}

/** feature → the first finished lesson (in curriculum order) that teaches it. */
export function featureLessons(completedRules) {
  const done = new Set(completedRules);
  const out = new Map();
  for (const rule of RULES) {
    if (!done.has(rule.key)) continue;
    for (const feature of rule.quiz?.teaches ?? []) {
      if (!out.has(feature)) out.set(feature, rule.key);
    }
  }
  return out;
}

/** Word refs (`s:a:w`) inside app phraseRefs (`exact:…@NOM`, `a,b`, `particle:…`). */
export function wordRefsFromPhraseRefs(phraseRefs) {
  const out = [];
  for (const raw of phraseRefs ?? []) {
    const ref = String(raw ?? '');
    if (ref.startsWith('particle:')) continue;
    const body = ref.replace(/^exact:/, '').replace(/@[A-Z]+$/, '');
    for (const part of body.split(',')) {
      const bits = part.split(':').map(Number);
      if (bits.length === 3 && bits.every(Number.isFinite)) {
        out.push({ surahId: bits[0], ayahNo: bits[1], wordNo: bits[2] });
      }
    }
  }
  return out;
}

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Up to `count` unseen words, one per root and per spelling, preferring the
 * learner's weak roots. Each is `{ surahId, ayahNo, wordNo, phraseRef, root,
 * features, relatedRules }`.
 */
export async function findCrossPollinated({
  completedRules,
  knownRoots,
  seenPhraseRefs,
  weakRoots = [],
  count = 3,
}) {
  const lessons = featureLessons(completedRules);
  if (lessons.size < 2) return [];
  const known = new Set(knownRoots);
  if (known.size === 0) return [];

  const index = await ensureWordIndex();
  const seenRefs = new Set();
  const seenTexts = new Set();
  for (const ref of wordRefsFromPhraseRefs(seenPhraseRefs)) {
    seenRefs.add(`${ref.surahId}:${ref.ayahNo}:${ref.wordNo}`);
    const text = getWordText(ref.surahId, ref.ayahNo, ref.wordNo);
    if (text) seenTexts.add(normalizeArabic(text));
  }

  const candidates = index.filter((w) => {
    if (!known.has(w.root)) return false;
    if (!w.features.every((f) => lessons.has(f))) return false;
    const fromLessons = new Set(w.salient.map((f) => lessons.get(f)));
    if (fromLessons.size < 2) return false;
    return !seenRefs.has(`${w.surahId}:${w.ayahNo}:${w.wordNo}`);
  });

  const weak = new Set(weakRoots);
  const ordered = [
    ...shuffle(candidates.filter((w) => weak.has(w.root))),
    ...shuffle(candidates.filter((w) => !weak.has(w.root))),
  ];

  const out = [];
  const usedRoots = new Set();
  const usedTexts = new Set();
  for (const w of ordered) {
    if (out.length >= count) break;
    if (usedRoots.has(w.root)) continue;
    const text = normalizeArabic(getWordText(w.surahId, w.ayahNo, w.wordNo) ?? '');
    if (!text || seenTexts.has(text) || usedTexts.has(text)) continue;
    usedRoots.add(w.root);
    usedTexts.add(text);
    out.push({
      surahId: w.surahId,
      ayahNo: w.ayahNo,
      wordNo: w.wordNo,
      phraseRef: `${w.surahId}:${w.ayahNo}:${w.wordNo}`,
      root: w.root,
      features: w.features,
      relatedRules: [...new Set(w.features.map((f) => lessons.get(f)))],
    });
  }
  return out;
}
