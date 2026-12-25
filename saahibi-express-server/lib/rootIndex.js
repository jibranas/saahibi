import { RootMeaning } from '../models/RootMeaning.js';
import { readSnapshot } from './corpusSnapshot.js';
import { allSegments, ensureMorphologyStore } from './morphologyStore.js';

/**
 * Corpus root (`جهر`) → `rootMeaning` document, built once in memory.
 *
 * The collection's `root.letters` are not written the way the corpus writes
 * roots: `ج/هـ/ر` (tatweel), `خ/ز/و-ي` (weak-letter alternatives), `ج-م-م`
 * (dashes), `أ/ن/ي (أ/ن/و-ي)` (notes), `ج/ي/ء` for `جيأ` (hamza seat), and
 * about 140 documents are stored back to front (`ك/ل/م` holds مَلَكَ, مُلْك).
 * Each document's spelling is parsed into candidate roots, forward and
 * reversed, and the direction is chosen by which one its own forms spell.
 */

const WEAK = new Set(['و', 'ي', 'ا', 'أ']);
const LETTER_FOLD = {
  'ء': 'أ',
  'إ': 'أ',
  'آ': 'أ',
  'ئ': 'أ',
  'ؤ': 'أ',
  'ٱ': 'ا',
  'ى': 'ي',
};
const MARKS = /[\u064B-\u065F\u0670\u0640\u06D6-\u06ED\s]/g;

function foldLetter(char) {
  return LETTER_FOLD[char] ?? char;
}

/** Comparable corpus root: hamza seats and alif maqsura folded. */
export function foldRoot(root) {
  return [...String(root ?? '').replace(MARKS, '')].map(foldLetter).join('');
}

/**
 * Letter slots of a stored spelling; each slot lists its alternatives.
 * `ح-ل-و/ي` → [[ح], [ل], [و, ي]]. Null when it is not a root at all
 * (a word like `كَافُور`, or a typo with Latin letters).
 */
function parseSlots(letters) {
  const text = String(letters ?? '')
    .replace(/\([^)]*\)/g, '')
    .replace(MARKS, '');
  if (!/^[\u0621-\u064A/-]+$/.test(text)) return null;

  const parts = text.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) {
    const chars = parts[0].includes('-') ? parts[0].split('-') : [...parts[0]];
    return chars.filter(Boolean).map((c) => [foldLetter(c)]);
  }

  const slots = [];
  for (const part of parts) {
    const chars = part.split('-').filter(Boolean).map(foldLetter);
    if (chars.length > 1 && chars.every((c) => WEAK.has(c))) {
      slots.push([...new Set(chars)]);
    } else if (chars.length === 1 && WEAK.has(chars[0]) && parts[0].includes('-')) {
      // `ح-ل-و/ي`: a lone weak letter after a dashed run is an alternative.
      const last = slots[slots.length - 1];
      if (last && last.every((c) => WEAK.has(c))) last.push(chars[0]);
      else slots.push(chars);
    } else {
      for (const c of chars) slots.push([c]);
    }
  }

  // `ع/ش/و/ي`: two trailing weak letters are alternatives for the last radical.
  if (slots.length > 3) {
    const a = slots[slots.length - 2];
    const b = slots[slots.length - 1];
    if (a.length === 1 && b.length === 1 && WEAK.has(a[0]) && WEAK.has(b[0])) {
      slots.splice(slots.length - 2, 2, [a[0], b[0]]);
    }
  }
  return slots;
}

function expand(slots) {
  let keys = [''];
  for (const alternatives of slots) {
    const next = [];
    for (const key of keys) for (const c of alternatives) next.push(key + c);
    keys = next;
  }
  return [...new Set(keys)];
}

function bareForm(arabic) {
  return [...String(arabic ?? '').replace(MARKS, '')].map(foldLetter).join('');
}

function letterFits(char, radical) {
  if (char === radical) return true;
  if (radical === 'أ') return char === 'ا' || char === 'و' || char === 'ي';
  if (radical === 'و' || radical === 'ي') return char === 'ا' || char === 'و' || char === 'ي';
  return false;
}

/**
 * The root's letters appear in order in the form. Doubled radicals may be
 * written once (with shadda), and a weak final radical may drop out.
 */
function spellsRoot(form, root) {
  const radicals = [...root].filter((c, i, all) => c !== all[i - 1]);
  let i = 0;
  for (const char of form) {
    if (i < radicals.length && letterFits(char, radicals[i])) i++;
  }
  if (i === radicals.length) return true;
  return i === radicals.length - 1 && WEAK.has(radicals[radicals.length - 1]);
}

function directionScore(forms, root) {
  if (forms.length === 0) return 0;
  return forms.filter((f) => spellsRoot(f, root)).length / forms.length;
}

let index = null;
let building = null;
let docsLoading = null;

/**
 * Every rootMeaning document, reduced to `_id`, `root.letters`,
 * `root.total_occurrences` and `root.forms[].arabic`. Shared with
 * `phraseForms.js` so a cold start reads the dictionary once.
 */
export function rootMeaningDocs() {
  docsLoading ??= (async () => {
    const snapshot = await readSnapshot('rootMeanings');
    if (snapshot) return snapshot;
    return RootMeaning.find(
      {},
      { 'root.letters': 1, 'root.total_occurrences': 1, 'root.forms.arabic': 1 }
    ).lean();
  })().catch((err) => {
    docsLoading = null;
    throw err;
  });
  return docsLoading;
}

async function buildIndex() {
  const startedAt = Date.now();
  await ensureMorphologyStore();

  const corpus = new Map();
  for (const segment of allSegments()) {
    const raw = String(segment.Root ?? '').trim();
    if (!raw) continue;
    const key = foldRoot(raw);
    const entry = corpus.get(key);
    if (entry) entry.segments++;
    else corpus.set(key, { root: raw, segments: 1 });
  }

  const docs = await rootMeaningDocs();

  const byRoot = new Map();
  const outside = new Map();
  const reversed = [];
  const collisions = [];
  const unresolved = [];

  const claim = (map, key, candidate) => {
    const current = map.get(key);
    if (!current) {
      map.set(key, candidate);
      return;
    }
    const better =
      candidate.score > current.score ||
      (candidate.score === current.score && candidate.occurrences > current.occurrences);
    if (map === byRoot) {
      collisions.push({
        root: corpus.get(key)?.root ?? key,
        kept: better ? candidate.letters : current.letters,
        dropped: better ? current.letters : candidate.letters,
      });
    }
    if (better) map.set(key, candidate);
  };

  for (const doc of docs) {
    const letters = doc.root?.letters ?? '';
    const slots = parseSlots(letters);
    if (!slots || slots.length < 2) {
      unresolved.push(letters);
      continue;
    }
    const forms = (doc.root?.forms ?? []).map((f) => bareForm(f.arabic)).filter(Boolean);
    const occurrences = Number(doc.root?.total_occurrences) || 0;

    const candidates = [];
    for (const [direction, ordered] of [
      ['forward', slots],
      ['reversed', [...slots].reverse()],
    ]) {
      for (const key of expand(ordered)) {
        candidates.push({ key, direction, score: directionScore(forms, key) });
      }
    }
    // The forms decide the direction first; a corpus root only breaks ties.
    // `و/س/ع` holds عَسَى, so it reads عسو (no such corpus root, عسي is) and
    // must not claim وسع just because that one is in the corpus.
    const rank = (c) => [c.score, corpus.has(c.key) ? 1 : 0, c.direction === 'forward' ? 1 : 0];
    candidates.sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    });
    const best = candidates[0];
    const chosen = candidates.filter(
      (c) => c.direction === best.direction && c.score === best.score
    );
    const inCorpus = chosen.filter((c) => corpus.has(c.key));

    for (const c of chosen) {
      if (!corpus.has(c.key)) {
        claim(outside, c.key, { id: doc._id, letters, score: c.score, occurrences });
      }
    }
    if (inCorpus.length === 0) {
      unresolved.push(letters);
      continue;
    }
    if (best.direction === 'reversed') {
      reversed.push({ letters, root: corpus.get(inCorpus[0].key).root });
    }
    for (const c of inCorpus) {
      claim(byRoot, c.key, { id: doc._id, letters, score: c.score, occurrences });
    }
  }

  // ندي finds `ن/د/و`: a weak final radical is written either way.
  const swapped = { و: 'ي', ي: 'و' };
  for (const key of corpus.keys()) {
    if (byRoot.has(key)) continue;
    const last = key[key.length - 1];
    if (!swapped[last]) continue;
    const alt = key.slice(0, -1) + swapped[last];
    const hit = outside.get(alt);
    if (hit) byRoot.set(key, hit);
  }

  const missing = [...corpus]
    .filter(([key]) => !byRoot.has(key))
    .map(([, v]) => v)
    .sort((a, b) => b.segments - a.segments);

  console.log(
    `[root-index] ${corpus.size - missing.length}/${corpus.size} corpus roots → ` +
      `${docs.length} rootMeaning docs (${reversed.length} reversed) in ${Date.now() - startedAt}ms`
  );

  const rootsByDoc = new Map();
  for (const [key, hit] of byRoot) {
    const id = String(hit.id);
    if (!rootsByDoc.has(id)) rootsByDoc.set(id, []);
    rootsByDoc.get(id).push(corpus.get(key).root);
  }

  return {
    byRoot,
    rootsByDoc,
    report: {
      corpusRoots: corpus.size,
      matched: corpus.size - missing.length,
      missing,
      reversed,
      collisions,
      unresolved,
    },
  };
}

/** Build the index on first use and reuse it thereafter. */
export function ensureRootIndex() {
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

/** `_id` of the rootMeaning document for a corpus root, or null. */
export function docIdForRoot(compactRoot) {
  return index?.byRoot.get(foldRoot(compactRoot))?.id ?? null;
}

/** Corpus roots (as the corpus spells them) served by a rootMeaning document. */
export function rootsForDocId(id) {
  return index?.rootsByDoc.get(String(id)) ?? [];
}

/** Coverage, reversed documents, collisions and unparsable spellings. */
export function rootIndexReport() {
  return index?.report ?? null;
}
