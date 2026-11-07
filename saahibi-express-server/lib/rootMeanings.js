import { Morphology } from '../models/Morphology.js';
import { RootMeaning } from '../models/RootMeaning.js';
import { docIdForRoot, ensureRootIndex } from './rootIndex.js';

/** Morphology `Root` (compact) → rootMeaning `root.letters` (slashed). */
export function compactToSlashedRoot(compactRoot) {
  const compact = String(compactRoot ?? '').trim();
  if (!compact) return '';
  return [...compact].join('/');
}

function glossesOf(meaning) {
  return String(meaning ?? '')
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

function cleanGloss(gloss) {
  return gloss
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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
 * One entry per word form, with its own Quran count and its glosses
 * de-duplicated. Unlike the cloud, counts are never shared between glosses,
 * so they add up to the root's real total.
 */
export function buildFormMeanings(forms) {
  const result = [];
  for (const form of Array.isArray(forms) ? forms : []) {
    const count = Number(form?.occurrences) || 0;
    if (count <= 0) continue;
    const seen = new Set();
    const meanings = [];
    const definitions = Array.isArray(form?.definitions) ? form.definitions : [];
    for (const definition of definitions) {
      for (const gloss of glossesOf(definition?.meaning)) {
        const clean = cleanGloss(gloss);
        const key = clean.toLowerCase();
        if (!clean || seen.has(key)) continue;
        seen.add(key);
        meanings.push(clean);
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

/**
 * `letters` are rebuilt from the corpus root rather than taken from the
 * document, whose spelling can carry tatweel or run back to front.
 */
function toClientPayload(compactRoot, doc) {
  const root = doc?.root;
  if (!root) return null;

  return {
    root: compactRoot,
    letters: compactToSlashedRoot(compactRoot),
    transliteration: root.transliteration ?? '',
    cloud: buildMeaningCloud(root.forms),
    forms: buildFormMeanings(root.forms),
  };
}

export async function fetchRootMeaningByCompactRoot(compactRoot) {
  const compact = String(compactRoot ?? '').trim();
  if (!compact) return null;

  await ensureRootIndex();
  const id = docIdForRoot(compact);
  if (!id) return null;
  const doc = await RootMeaning.findById(id).lean();
  if (!doc) return null;

  return toClientPayload(compact, doc);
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
