import { bareKey } from '../../saahibi-app/utils/formMatch.js';
import { RootMeaning } from '../models/RootMeaning.js';
import { allSegments } from './morphologyStore.js';
import { ensureCorpus, getWordText } from './quranCorpus.js';
import { ensureRootIndex, rootsForDocId } from './rootIndex.js';

/**
 * Multi-word root-meaning forms (`اِثْنَتَا عَشْرَةَ`, `رُوحُ الْقُدُس`)
 * indexed so a Quran word can find the phrase it belongs to, including when
 * the dictionary files that phrase under the neighbour's root.
 */

const PREFIXES = new Set(['و', 'ف', 'ب', 'ل', 'ك']);
const TATWEEL = /\u0640+$/;

let index = null;
let building = null;

function variantsOf(arabic) {
  return String(arabic ?? '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
}

function tokensOf(variant) {
  return variant.split(/\s+/).filter(Boolean);
}

/**
 * Bare spellings a Quran word or dictionary token can be known by: itself,
 * without a one-letter prefix, and without a dual/case ا or ي.
 */
function tokenKeys(text) {
  const key = bareKey(text);
  if (!key) return [];
  const keys = new Set([key]);
  if (key.length > 1 && PREFIXES.has(key[0])) keys.add(key.slice(1));
  for (const current of [...keys]) {
    if (current.endsWith('ا') || current.endsWith('ي')) {
      keys.add(current.slice(0, -1));
    }
  }
  return [...keys].filter(Boolean);
}

function isPrefixToken(token) {
  return TATWEEL.test(String(token ?? ''));
}

function tokenMatches(quranText, dictToken) {
  if (!quranText || !dictToken) return false;
  const dictBare = bareKey(String(dictToken).replace(TATWEEL, ''));
  if (!dictBare) return false;
  const quranKeys = tokenKeys(quranText);
  if (isPrefixToken(dictToken)) {
    return quranKeys.some((key) => key.startsWith(dictBare));
  }
  const dictKeys = new Set(tokenKeys(dictToken));
  return quranKeys.some((key) => dictKeys.has(key));
}

function addToLookup(lookup, key, entry) {
  if (!key) return;
  if (!lookup.has(key)) lookup.set(key, []);
  lookup.get(key).push(entry);
}

async function buildIndex() {
  const startedAt = Date.now();
  await Promise.all([ensureCorpus(), ensureRootIndex()]);

  const wordRoot = new Map();
  for (const segment of allSegments()) {
    const root = String(segment.Root ?? '').trim();
    if (!root) continue;
    const key = `${segment.SurahId}:${segment.AyahNo}:${segment.WordNo}`;
    if (!wordRoot.has(key)) wordRoot.set(key, root);
  }

  const docs = await RootMeaning.find({}, { 'root.forms.arabic': 1 }).lean();
  const lookup = new Map();
  const forms = [];
  const seen = new Set();

  for (const doc of docs) {
    const roots = rootsForDocId(doc._id);
    if (roots.length === 0) continue;
    for (const form of doc.root?.forms ?? []) {
      const arabic = String(form?.arabic ?? '').trim();
      const body = arabic.replace(/^\(\d+\)\s*/, '');
      if (!/\s/.test(body)) continue;
      for (const variant of variantsOf(arabic)) {
        const tokens = tokensOf(variant);
        if (tokens.length < 2) continue;
        for (const root of roots) {
          const id = `${root}|${arabic}|${variant}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const entry = { root, arabic, variant, tokens };
          forms.push(entry);
          for (const token of tokens) {
            for (const key of tokenKeys(token)) addToLookup(lookup, key, entry);
          }
        }
      }
    }
  }

  console.log(
    `[phrase-forms] ${forms.length} phrase variants across ${lookup.size} tokens ` +
      `in ${Date.now() - startedAt}ms`
  );

  return { lookup, forms, wordRoot };
}

/** Build the phrase index on first use and reuse it thereafter. */
export function ensurePhraseIndex() {
  if (index) return Promise.resolve(index);
  if (!building) {
    building = buildIndex()
      .then((built) => {
        index = built;
        building = null;
        return index;
      })
      .catch((err) => {
        building = null;
        throw err;
      });
  }
  return building;
}

export function allPhraseForms() {
  return index?.forms ?? [];
}

/**
 * The multi-word root-meaning form this Quran word belongs to, or null.
 * Prefers a phrase filed under the word's own root, then the longer span.
 */
export function phraseForWord(surahId, ayahNo, wordNo) {
  if (!index) return null;
  const text = getWordText(surahId, ayahNo, wordNo);
  if (!text) return null;

  const candidates = new Set();
  for (const key of tokenKeys(text)) {
    for (const entry of index.lookup.get(key) ?? []) candidates.add(entry);
  }
  if (candidates.size === 0) return null;

  const ownRoot = index.wordRoot.get(`${surahId}:${ayahNo}:${wordNo}`) ?? null;
  const hits = [];

  for (const entry of candidates) {
    for (let slot = 0; slot < entry.tokens.length; slot++) {
      if (!tokenMatches(text, entry.tokens[slot])) continue;
      const start = Number(wordNo) - slot;
      const wordNos = [];
      let ok = true;
      for (let i = 0; i < entry.tokens.length; i++) {
        const n = start + i;
        const neighbour = i === slot ? text : getWordText(surahId, ayahNo, n);
        if (!tokenMatches(neighbour, entry.tokens[i])) {
          ok = false;
          break;
        }
        wordNos.push(n);
      }
      if (ok) hits.push({ root: entry.root, arabic: entry.arabic, wordNos });
    }
  }

  if (hits.length === 0) return null;
  hits.sort((a, b) => {
    const own = (a.root === ownRoot ? 0 : 1) - (b.root === ownRoot ? 0 : 1);
    return own || b.wordNos.length - a.wordNos.length;
  });
  return hits[0];
}
