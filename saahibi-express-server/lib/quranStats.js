import { allSegments, ensureMorphologyStore } from './morphologyStore.js';

/** POS codes that can carry the word's "main" grammatical identity. */
const STEM_POS = new Set(['N', 'PN', 'ADJ', 'PRON', 'DEM', 'REL', 'V', 'IMPN']);

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

/**
 * Pick the segment that best represents the word: prefer one with a root,
 * then one with a nominal case, then any stem POS, then the last segment.
 */
export function pickMainSegment(segments) {
  return (
    segments.find((s) => s.Root && String(s.Root).trim() !== '') ??
    segments.find((s) => s.NominalCase && String(s.NominalCase).trim() !== '') ??
    segments.find((s) => STEM_POS.has(String(s.PartOfSpeech))) ??
    segments[segments.length - 1] ??
    null
  );
}

/**
 * Quran-wide totals the Vocab screens measure progress against:
 * `{ words, distinctWords, roots, rootWords: { [compactRoot]: count } }`.
 * A distinct word is keyed like the app's vocab (dictionary form, else the
 * bare letters); `rootWords` counts every word whose main root it is.
 */
function computeStats(segments) {
  const lemmas = new Set();
  const rootWords = {};
  let words = 0;
  let current = [];
  let currentKey = null;

  const flush = () => {
    if (current.length === 0) return;
    words += 1;
    const main = pickMainSegment(current);
    const lemma = String(main?.Lemma ?? '').trim();
    const bare = current.map((s) => s.Text ?? '').join('').replace(DIACRITICS, '');
    const key = lemma ? `lemma:${lemma}` : bare ? `text:${bare}` : null;
    if (key) lemmas.add(key);
    const root = String(main?.Root ?? '').replace(/\s/g, '');
    if (root) rootWords[root] = (rootWords[root] ?? 0) + 1;
  };

  for (const segment of segments) {
    const key = `${segment.SurahId}:${segment.AyahNo}:${segment.WordNo}`;
    if (key !== currentKey) {
      flush();
      current = [];
      currentKey = key;
    }
    current.push(segment);
  }
  flush();

  return {
    words,
    distinctWords: lemmas.size,
    roots: Object.keys(rootWords).length,
    rootWords,
  };
}

let stats = null;

export async function quranStats() {
  if (stats) return stats;
  await ensureMorphologyStore();
  stats = computeStats(allSegments());
  return stats;
}
