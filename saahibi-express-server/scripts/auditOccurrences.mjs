/**
 * Check that "In the Quran" occurrences stay on the same word.
 *
 *   node scripts/auditOccurrences.mjs
 *
 * Occurrences are looked up by letters (or vowelled text), then filtered by
 * the word's segment lemmas so homographs such as جَنَّة (garden), جِنَّة
 * (madness) and جُنَّة (shield) no longer share ayahs. Reports the letter
 * spellings that mix several words with before/after counts, and checks that
 * the lemma filter only ever removes matches. Read-only. Exits non-zero on a
 * failed check.
 */
import 'dotenv/config';

import mongoose from 'mongoose';

import { connectDb } from '../db.js';
import {
  describePhrase,
  ensureCorpus,
  findOccurrences,
  getAyahWords,
} from '../lib/quranCorpus.js';

const SURAH_COUNT = 114;

function allWords() {
  const out = [];
  for (let surahId = 1; surahId <= SURAH_COUNT; surahId += 1) {
    for (let ayahNo = 1; ; ayahNo += 1) {
      const words = getAyahWords(surahId, ayahNo);
      if (words.length === 0) break;
      for (const word of words) out.push({ surahId, ayahNo, ...word });
    }
  }
  return out;
}

function refOf(word) {
  return { surahId: word.surahId, ayahNo: word.ayahNo, wordNo: word.wordNo };
}

function occurrences(word, { mode = 'normalized', lemmas = true } = {}) {
  const phrase = describePhrase([refOf(word)]);
  const query = lemmas ? phrase : { ...phrase, lemmaKeys: null };
  return findOccurrences(query, { mode }).refs.map((r) =>
    getAyahWords(r.surahId, r.ayahNo).find((w) => w.wordNo === r.wordNo)
  );
}

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

/** First word with these letters whose vowelled text starts with `prefix`. */
function sample(words, norm, prefix) {
  return words.find((w) => w.norm === norm && w.text.normalize('NFC').startsWith(prefix.normalize('NFC')));
}

/** Every match of `word` starts with `prefix` and none starts with `other`. */
function expectOnly(words, norm, prefix, { count, others = [] } = {}) {
  const word = sample(words, norm, prefix);
  if (!word) {
    check(`${prefix} (${norm})`, false, 'no sample word in the corpus');
    return;
  }
  const before = occurrences(word, { lemmas: false });
  const after = occurrences(word);
  const texts = after.map((w) => w.text.normalize('NFC'));
  const stray = texts.filter((t) =>
    others.some((o) => t.startsWith(o.normalize('NFC')))
  );
  const label = `${word.text} ${word.surahId}:${word.ayahNo}:${word.wordNo}`;
  check(
    `${label} matches only its own word`,
    stray.length === 0 && (count == null || after.length === count),
    `${before.length} → ${after.length}` +
      (count != null ? ` (expected ${count})` : '') +
      (stray.length ? `, strays: ${[...new Set(stray)].join(' ')}` : '')
  );
}

async function main() {
  await connectDb();
  await ensureCorpus();
  const words = allWords();
  console.log(`[audit] ${words.length} words\n`);

  // Letter spellings shared by different words.
  const byNorm = new Map();
  for (const word of words) {
    let byLemma = byNorm.get(word.norm);
    if (!byLemma) {
      byLemma = new Map();
      byNorm.set(word.norm, byLemma);
    }
    if (!byLemma.has(word.lemmaKey)) byLemma.set(word.lemmaKey, []);
    byLemma.get(word.lemmaKey).push(word);
  }
  const mixed = [...byNorm.entries()]
    .filter(([, byLemma]) => byLemma.size > 1)
    .map(([norm, byLemma]) => ({
      norm,
      total: [...byLemma.values()].reduce((n, ws) => n + ws.length, 0),
      byLemma,
    }))
    .sort((a, b) => b.total - a.total);
  const mixedWords = mixed.reduce((n, m) => n + m.total, 0);
  console.log(
    `${mixed.length} letter spellings mix several words ` +
      `(${mixedWords} word positions). Top 15, letters-only count → per word:`
  );
  for (const { norm, total, byLemma } of mixed.slice(0, 15)) {
    const parts = [...byLemma.entries()]
      .map(([lemma, ws]) => `${lemma || '(none)'} ${ws.length}`)
      .join(', ');
    console.log(`  ${norm}  ${total} → ${parts}`);
  }
  console.log('');

  // Specific homographs.
  expectOnly(words, 'جنة', 'جِ', { count: 5, others: ['جَ', 'جُ'] });
  expectOnly(words, 'جنة', 'جَ', { others: ['جِ', 'جُ'] });
  expectOnly(words, 'من', 'مَن', { others: ['مِن'] });
  expectOnly(words, 'من', 'مِن', { others: ['مَن'] });
  expectOnly(words, 'ان', 'إِنَّ', { others: ['أَن', 'إِن\u0652', 'أَنَّ'] });
  expectOnly(words, 'ان', 'أَن\u0652', { others: ['إِن', 'أَنَّ'] });

  // Case endings of the same word still match in letters-only mode.
  const shakur = sample(words, 'شكور', 'شَكُور');
  if (shakur) {
    const texts = new Set(occurrences(shakur).map((w) => w.exact));
    check(
      `${shakur.text} still matches every case ending`,
      texts.size > 1,
      [...texts].join(' ')
    );
  } else {
    check('شَكُور sample', false, 'not found');
  }

  // The lemma filter only removes matches, in both modes.
  let checked = 0;
  let notSubset = 0;
  let dropped = 0;
  const seen = new Set();
  for (const word of words) {
    const key = `${word.exact}|${word.lemmaKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const mode of ['normalized', 'exact']) {
      const phrase = describePhrase([refOf(word)]);
      const before = findOccurrences({ ...phrase, lemmaKeys: null }, { mode }).refs;
      const after = findOccurrences(phrase, { mode }).refs;
      const keys = new Set(before.map((r) => `${r.surahId}:${r.ayahNo}:${r.wordNo}`));
      if (after.some((r) => !keys.has(`${r.surahId}:${r.ayahNo}:${r.wordNo}`))) {
        notSubset += 1;
      }
      if (!after.some((r) => r.surahId === word.surahId && r.ayahNo === word.ayahNo && r.wordNo === word.wordNo)) {
        notSubset += 1;
      }
      dropped += before.length - after.length;
      checked += 1;
    }
  }
  check(
    `lemma filter only removes matches and keeps the source word (${checked} lookups)`,
    notSubset === 0,
    `${notSubset} violations, ${dropped} matches removed`
  );

  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
}

main()
  .then(async () => {
    await mongoose.disconnect();
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await mongoose.disconnect();
    process.exit(1);
  });
