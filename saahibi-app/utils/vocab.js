import AsyncStorage from '@react-native-async-storage/async-storage';

import { formId, matchForm, normalizeLetter } from './formMatch';

export { formId, matchForm };

const STORAGE_KEY = '@saahibi/vocab';

export const NO_ROOT_GROUP = 'no-root';
export const NO_ROOT_TITLE = 'Particles & pronouns';

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function stripDiacritics(text) {
  return String(text ?? '').replace(DIACRITICS, '').trim();
}

/**
 * A corpus gloss without the words it borrows from the verse:
 * "(is) God" -> "God", "(of the) Day" -> "Day". Null when nothing is left.
 */
export function cleanGloss(gloss) {
  const text = String(gloss ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

/** Root letters only: root-meaning sends "ر/ح/م", vocab stores "رحم". */
export function rootKey(root) {
  return stripDiacritics(String(root ?? '')).replace(/[^\u0621-\u063F\u0641-\u064A\u0671]/g, '');
}

function cleanRoot(root) {
  const compact = String(root ?? '').replace(/\s/g, '').trim();
  return compact || null;
}

/** Dictionary form when the corpus has one, else the bare consonants. */
export function vocabKey(word) {
  const lemma = String(word?.grammar?.lemma ?? '').trim();
  if (lemma) return `lemma:${lemma}`;
  const bare = stripDiacritics(word?.text);
  return bare ? `text:${bare}` : null;
}

function isEntry(value) {
  return (
    value &&
    typeof value === 'object' &&
    typeof value.key === 'string' &&
    typeof value.text === 'string'
  );
}

export async function loadVocab() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const entries = {};
    for (const value of Object.values(parsed)) {
      if (isEntry(value)) entries[value.key] = value;
    }
    return entries;
  } catch {
    return {};
  }
}

export async function saveVocab(entries) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

/**
 * Fold one card's words into `entries`. Returns the next entries object and
 * the words seen for the first time, in card order. Words without usable
 * text are ignored.
 */
export function mergeCardWords(entries, words, { ruleKey, now = Date.now() } = {}) {
  const next = { ...entries };
  const added = [];

  for (const word of words) {
    const key = vocabKey(word);
    if (!key || word.text == null || word.text === '…') continue;

    const existing = next[key];
    const nomText = String(word.grammar?.nominalCase ?? '').includes('NOM') ? word.text : null;
    if (existing) {
      const forms = existing.forms.includes(word.text)
        ? existing.forms
        : [...existing.forms, word.text];
      next[key] = {
        ...existing,
        forms,
        nomText: existing.nomText ?? nomText,
        gloss: existing.gloss ?? word.gloss ?? null,
        count: existing.count + 1,
        lastSeenAt: now,
      };
      continue;
    }

    const entry = {
      key,
      lemma: word.grammar?.lemma ?? null,
      root: cleanRoot(word.grammar?.root),
      text: word.text,
      nomText,
      forms: [word.text],
      gloss: word.gloss ?? null,
      partOfSpeech: word.grammar?.partOfSpeech ?? null,
      count: 1,
      firstSeenAt: now,
      lastSeenAt: now,
      ruleKey: ruleKey ?? null,
      ref:
        word.surahId != null && word.wordNo != null
          ? { surahId: word.surahId, ayahNo: word.ayahNo, wordNo: word.wordNo }
          : null,
    };
    next[key] = entry;
    added.push(entry);
  }

  return { entries: next, added };
}

export const ARABIC_LETTERS = [
  'ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص',
  'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
];

const LETTER_RANK = new Map(ARABIC_LETTERS.map((letter, i) => [letter, i]));

/** Ids of the root forms a group's collected words are spelled as. */
export function learnedFormsOf(entries, rootData) {
  const set = new Set();
  if (!rootData?.forms?.length) return set;
  for (const entry of entries) {
    const grammar = { lemma: entry.lemma, partOfSpeech: entry.partOfSpeech };
    for (const text of entry.forms?.length ? entry.forms : [entry.text]) {
      const id = formId(matchForm({ text, grammar }, rootData));
      if (id) set.add(id);
    }
  }
  return set;
}

/**
 * Forms on a card that are new to a root the learner already had words from.
 * `previousEntries` is the vocab before the card was recorded, `wordForms`
 * the matched form of each word (aligned with `words`), and `rootData` a
 * Map from each word's root to its root-meaning payload. A root with no
 * earlier words is a new root, not a new form, so it yields nothing.
 * Returns `[{ root, form, before, learned, total }]`, counted like
 * `rootProgress` so the numbers agree with the vocab list.
 */
export function newlyUnlockedForms({ previousEntries, words, wordForms, rootData }) {
  if (!previousEntries || !rootData) return [];
  const all = Object.values(previousEntries);
  const byRoot = new Map();
  const seen = new Set();

  words.forEach((word, i) => {
    const form = wordForms[i];
    const id = formId(form);
    if (!id || seen.has(id)) return;
    const root = word.grammar?.phrase?.root ?? word.grammar?.root;
    const data = rootData.get(root);
    const key = rootKey(root);
    if (!key || !data?.forms?.length) return;

    let slot = byRoot.get(key);
    if (!slot) {
      const prior = all.filter((e) => e.root && rootKey(e.root) === key);
      slot = {
        root: key,
        data,
        hasPrior: prior.length > 0,
        learned: learnedFormsOf(prior, data),
        added: [],
      };
      byRoot.set(key, slot);
    }
    if (!slot.hasPrior || slot.learned.has(id)) return;
    seen.add(id);
    slot.added.push(form);
  });

  const unlocks = [];
  for (const slot of byRoot.values()) {
    const total = slot.data.forms.length;
    const before = Math.min(Math.max(slot.learned.size, 1), total);
    const learned = Math.min(before + slot.added.length, total);
    for (const form of slot.added) {
      unlocks.push({ root: slot.root, form, before, learned, total });
    }
  }
  return unlocks;
}

/** "mercy, compassion; kindness": every sense of a form. */
export function formMeaning(form) {
  const meanings = (form?.meanings ?? []).filter(Boolean);
  return meanings.length > 0 ? meanings.join('; ') : null;
}

/** Index letter a root files under (hamza forms file under alif). */
export function letterOf(root) {
  const first = stripDiacritics(root).replace(/\s/g, '')[0];
  if (!first) return null;
  const letter = normalizeLetter(first);
  return LETTER_RANK.has(letter) ? letter : null;
}

function compareRoots(a, b) {
  const x = [...stripDiacritics(a)].map(normalizeLetter);
  const y = [...stripDiacritics(b)].map(normalizeLetter);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const rx = LETTER_RANK.get(x[i]) ?? 99;
    const ry = LETTER_RANK.get(y[i]) ?? 99;
    if (rx !== ry) return rx - ry;
  }
  return 0;
}

/**
 * Groups for display: one per root in Arabic alphabetical order, with every
 * rootless word in a single trailing group. Words inside a group are most
 * recently seen first.
 */
export function groupByRoot(entries) {
  const byRoot = new Map();
  const rootless = [];

  for (const entry of Object.values(entries)) {
    if (!entry.root) {
      rootless.push(entry);
      continue;
    }
    if (!byRoot.has(entry.root)) byRoot.set(entry.root, []);
    byRoot.get(entry.root).push(entry);
  }

  const byRecent = (a, b) => b.lastSeenAt - a.lastSeenAt;
  const groups = [...byRoot.entries()].map(([root, data]) => ({
    key: root,
    root,
    title: root,
    data: data.sort(byRecent),
    letter: letterOf(root),
    lastSeenAt: Math.max(...data.map((e) => e.lastSeenAt)),
  }));
  groups.sort((a, b) => compareRoots(a.root, b.root));

  if (rootless.length > 0) {
    groups.push({
      key: NO_ROOT_GROUP,
      root: null,
      title: NO_ROOT_TITLE,
      data: rootless.sort(byRecent),
      lastSeenAt: Math.max(...rootless.map((e) => e.lastSeenAt)),
    });
  }

  return groups;
}

/**
 * Flatten groups into phone-book rows: a header per index letter, then
 * rows of up to `columns` cards. Each row is tagged `isFirst` / `isLast`
 * within its letter so a rounded group container can be drawn per row.
 * Every row type has a fixed height, so `offsets` and `letterOffsets`
 * are exact for letter-strip jumps.
 */
export function buildGridRows(
  groups,
  { headerHeight, rowHeight, columns = 1 }
) {
  const rows = [];
  const letterOffsets = {};
  let offset = 0;

  const pushCards = (cards, keyPrefix) => {
    const lastStart = Math.max(0, Math.floor((cards.length - 1) / columns) * columns);
    for (let i = 0; i < cards.length; i += columns) {
      rows.push({
        type: 'row',
        key: `${keyPrefix}-${i}`,
        groups: cards.slice(i, i + columns),
        isFirst: i === 0,
        isLast: i === lastStart,
        offset,
        height: rowHeight,
      });
      offset += rowHeight;
    }
  };

  const byLetter = new Map();
  const tail = [];
  for (const group of groups) {
    if (!group.root || !group.letter) {
      tail.push(group);
      continue;
    }
    if (!byLetter.has(group.letter)) byLetter.set(group.letter, []);
    byLetter.get(group.letter).push(group);
  }

  for (const letter of ARABIC_LETTERS) {
    const cards = byLetter.get(letter);
    if (!cards) continue;
    letterOffsets[letter] = offset;
    rows.push({ type: 'header', key: `h-${letter}`, letter, offset, height: headerHeight });
    offset += headerHeight;
    pushCards(cards, letter);
  }

  if (tail.length > 0) {
    rows.push({ type: 'header', key: 'h-tail', letter: null, offset, height: headerHeight });
    offset += headerHeight;
    pushCards(tail, 'tail');
  }

  return { rows, letterOffsets };
}
