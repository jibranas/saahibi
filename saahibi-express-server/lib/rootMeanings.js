import { lendMeanings } from '../../saahibi-app/utils/formMatch.js';
import { Morphology } from '../models/Morphology.js';
import { RootMeaning } from '../models/RootMeaning.js';
import { RootSummary } from '../models/RootSummary.js';
import { allSegments, ensureMorphologyStore } from './morphologyStore.js';
import { pickMainSegment } from './quranStats.js';
import { docIdForRoot, ensureRootIndex } from './rootIndex.js';

/** Morphology `Root` (compact) → rootMeaning `root.letters` (slashed). */
export function compactToSlashedRoot(compactRoot) {
  const compact = String(compactRoot ?? '').trim();
  if (!compact) return '';
  return [...compact].join('/');
}

const LEADING_ROMAN = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\s+(?=[[(\d])/;
const LEADING_NOTE = /^\[[^\]]*\]\s*/;
const LEADING_NUMBER = /^\(?\d+\)?\s+/;

/**
 * A dictionary definition such as
 * `I [n., pl. كُفَّار kuffār] 2 husbandman, planter, farmer` → the sense
 * `husbandman, planter, farmer`. Sub-entry numerals, grammar notes, sense
 * numbers and asides are dropped; commas inside the sense are kept.
 */
export function senseOf(meaning) {
  let text = String(meaning ?? '').trim();
  for (let prev = null; prev !== text; ) {
    prev = text;
    text = text
      .replace(LEADING_ROMAN, '')
      .replace(LEADING_NUMBER, '')
      .replace(LEADING_NOTE, '')
      .replace(/^[\s,;:.]+/, '');
  }
  for (let prev = null; prev !== text; ) {
    prev = text;
    text = text.replace(/\s*\([^()]*\)/g, '').replace(/\s*\[[^[\]]*\]/g, '');
  }
  text = text
    .replace(/[[\]]/g, '')
    .replace(/(^|\s)[a-h]\)\s+/g, '$1')
    .replace(/\*/g, '')
    .replace(/(^|[\s,;])['‘“"]/g, '$1')
    .replace(/['’”"](?=$|[\s,;.!?])/g, '')
    .replace(/\s+([,;.!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:]+|[\s,;:]+$/g, '')
    .trim();
  return text;
}

function glossesOf(meaning) {
  return senseOf(meaning)
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * One cloud entry per gloss. A form's Quran count is shared by every gloss
 * in its definitions. Identical glosses (ignoring case) add their counts.
 */
export function buildMeaningCloud(forms) {
  const totals = new Map();
  for (const form of Array.isArray(forms) ? forms : []) {
    const weight = Number(form?.occurrences) || 0;
    if (weight <= 0) continue;
    const definitions = Array.isArray(form?.definitions) ? form.definitions : [];
    for (const definition of definitions) {
      for (const gloss of glossesOf(definition?.meaning)) {
        const key = gloss.toLowerCase();
        const current = totals.get(key);
        if (current) current.count += weight;
        else totals.set(key, { text: gloss, count: weight });
      }
    }
  }
  return [...totals.values()].sort(
    (a, b) => b.count - a.count || a.text.localeCompare(b.text)
  );
}

/** `(1) أَسْفَار` → `أَسْفَار`. The sense number stays in the transliteration. */
function stripSensePrefix(arabic) {
  return String(arabic ?? '')
    .replace(/^\(\d+\)\s*/, '')
    .trim();
}

function lastStem(arabic) {
  const last = String(arabic ?? '')
    .trim()
    .split(/\s+/)
    .pop();
  let key = last
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ت');
  if (key.endsWith('ت')) key = key.slice(0, -1);
  return key;
}

function wordCount(arabic) {
  return String(arabic ?? '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * One entry per word form, with its own Quran count, one meaning per
 * dictionary sense (de-duplicated). Unlike the cloud, counts are never
 * shared between glosses, so they add up to the root's real total.
 */
export function buildFormMeanings(forms) {
  const result = [];
  for (const form of Array.isArray(forms) ? forms : []) {
    const count = Number(form?.occurrences) || 0;
    if (count <= 0) continue;
    const meanings = [];
    const definitions = Array.isArray(form?.definitions) ? form.definitions : [];
    for (const definition of definitions) {
      const sense = senseOf(definition?.meaning);
      const key = sense.toLowerCase();
      if (sense && !meanings.some((m) => m.toLowerCase() === key)) {
        meanings.push(sense);
      }
    }
    result.push({
      arabic: stripSensePrefix(form?.arabic ?? ''),
      transliteration: form?.transliteration ?? '',
      count,
      meanings,
    });
  }

  for (const form of result) {
    if (form.meanings.length > 0 || wordCount(form.arabic) < 2) continue;
    const stem = lastStem(form.arabic);
    const words = wordCount(form.arabic);
    const sibling = result.find(
      (other) =>
        other !== form &&
        other.meanings.length > 0 &&
        wordCount(other.arabic) === words &&
        lastStem(other.arabic) === stem
    );
    if (sibling) form.meanings = [...sibling.meanings];
  }

  return result.sort((a, b) => b.count - a.count);
}

let wordsByRoot = null;

/**
 * Every root-bearing Quran word grouped by its corpus root, shaped as the
 * app passes words to `matchForm` (grammar as `/api/word-grammar` sends it).
 */
export function corpusWordsByRoot() {
  if (wordsByRoot) return wordsByRoot;
  const byRoot = new Map();
  let parts = [];
  const flush = () => {
    const main = pickMainSegment(parts);
    const root = String(main?.Root ?? '').trim();
    if (root) {
      if (!byRoot.has(root)) byRoot.set(root, []);
      byRoot.get(root).push({
        text: parts.map((s) => s.Text ?? '').join(''),
        grammar: {
          lemma: main.Lemma || null,
          partOfSpeech: main.PartOfSpeech ?? null,
          number: main.Number ?? null,
          segments: parts.map((s) => ({ text: s.Text ?? '', root: s.Root || null })),
        },
      });
    }
    parts = [];
  };
  for (const segment of allSegments()) {
    const last = parts[parts.length - 1];
    if (
      last &&
      (last.SurahId !== segment.SurahId ||
        last.AyahNo !== segment.AyahNo ||
        last.WordNo !== segment.WordNo)
    ) {
      flush();
    }
    parts.push(segment);
  }
  if (parts.length > 0) flush();
  wordsByRoot = byRoot;
  return wordsByRoot;
}

/**
 * `letters` are rebuilt from the corpus root rather than taken from the
 * document, whose spelling can carry tatweel or run back to front.
 */
function toClientPayload(compactRoot, doc, words, summary) {
  const root = doc?.root;
  if (!root) return null;

  return {
    root: compactRoot,
    letters: compactToSlashedRoot(compactRoot),
    transliteration: root.transliteration ?? '',
    summary: summary ? { short: summary.short, senses: summary.senses ?? [] } : null,
    cloud: buildMeaningCloud(root.forms),
    forms: lendMeanings(buildFormMeanings(root.forms), words),
  };
}

const payloadCache = new Map();

export async function fetchRootMeaningByCompactRoot(compactRoot) {
  const compact = String(compactRoot ?? '').trim();
  if (!compact) return null;
  if (payloadCache.has(compact)) return payloadCache.get(compact);

  await Promise.all([ensureRootIndex(), ensureMorphologyStore()]);
  const id = docIdForRoot(compact);
  if (!id) return null;
  const [doc, summary] = await Promise.all([
    RootMeaning.findById(id).lean(),
    RootSummary.findOne({ root: compact }, { short: 1, senses: 1 }).lean(),
  ]);
  if (!doc) return null;

  const payload = toClientPayload(
    compact,
    doc,
    corpusWordsByRoot().get(compact) ?? [],
    summary
  );
  payloadCache.set(compact, payload);
  return payload;
}

export async function fetchRootMeaningForWord({ surahId, ayahNo, wordNo }) {
  if (surahId == null || ayahNo == null || wordNo == null) return null;

  const segments = await Morphology.find({
    SurahId: Number(surahId),
    AyahNo: Number(ayahNo),
    WordNo: Number(wordNo),
  })
    .sort({ SegmentNo: 1 })
    .lean();

  const withRoot = segments.find((s) => String(s.Root ?? '').trim());
  if (!withRoot) return null;

  return fetchRootMeaningByCompactRoot(withRoot.Root);
}
