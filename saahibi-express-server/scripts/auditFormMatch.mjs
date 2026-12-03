/**
 * Check how every root-bearing Quran word links to its root-meaning form.
 *
 *   node scripts/auditFormMatch.mjs
 *
 * Runs the app's matcher (`saahibi-app/utils/formMatch.js`) over the whole
 * corpus, the way the example card does: surface text first, then lemma.
 * Reports words whose letters fit several forms, which of those the vowels
 * could not separate, and how many words now get a different form than the
 * old letters-only lookup. Read-only. Exits non-zero on a failed check.
 */
import 'dotenv/config';

import mongoose from 'mongoose';

import { connectDb } from '../db.js';
import { getAyahWords } from '../lib/quranCorpus.js';
import {
  allPhraseForms,
  ensurePhraseIndex,
  phraseForWord,
} from '../lib/phraseForms.js';
import { ensureMorphologyStore } from '../lib/morphologyStore.js';
import { docIdForRoot, ensureRootIndex, rootIndexReport } from '../lib/rootIndex.js';
import { buildFormMeanings, corpusWordsByRoot } from '../lib/rootMeanings.js';
import { Morphology } from '../models/Morphology.js';
import { RootMeaning } from '../models/RootMeaning.js';
import { bareKey, formId, lendMeanings, matchForm } from '../../saahibi-app/utils/formMatch.js';

const STEM_POS = new Set(['N', 'PN', 'ADJ', 'PRON', 'DEM', 'REL', 'V', 'IMPN']);

/** Same pick as `/api/word-grammar`. */
function mainSegment(segments) {
  return (
    segments.find((s) => s.Root && String(s.Root).trim() !== '') ??
    segments.find((s) => s.NominalCase && String(s.NominalCase).trim() !== '') ??
    segments.find((s) => STEM_POS.has(String(s.PartOfSpeech))) ??
    segments[segments.length - 1]
  );
}

/** The previous lookup: first form (most used) with the same bare letters. */
function oldMatch(word, rootData) {
  for (const spelling of [word.text, word.grammar.lemma]) {
    if (!spelling) continue;
    const key = bareKey(spelling);
    const form = rootData.forms.find((f) => bareKey(f.arabic) === key);
    if (form) return form;
  }
  return null;
}

function candidatesFor(word, rootData) {
  for (const spelling of [word.text, word.grammar.lemma]) {
    if (!spelling) continue;
    const key = bareKey(spelling);
    const found = rootData.forms.filter((f) => bareKey(f.arabic) === key);
    if (found.length > 0) return { spelling, found };
  }
  return { spelling: null, found: [] };
}

/** Root data per corpus root, resolved (and meanings lent) the way the API does. */
async function loadRoots(words) {
  await Promise.all([ensureRootIndex(), ensureMorphologyStore()]);
  const docs = await RootMeaning.find({}, { 'root.letters': 1, 'root.forms': 1 }).lean();
  const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
  const byRoot = new Map();
  for (const root of new Set(words.map((w) => w.root))) {
    const doc = byId.get(String(docIdForRoot(root)));
    if (doc) {
      const forms = lendMeanings(
        buildFormMeanings(doc.root.forms),
        corpusWordsByRoot().get(root) ?? []
      );
      byRoot.set(root, { letters: doc.root.letters, forms });
    }
  }
  return byRoot;
}

async function loadWords() {
  const segments = await Morphology.find(
    { SurahId: { $gte: 1 } },
    {
      _id: 0,
      SurahId: 1,
      AyahNo: 1,
      WordNo: 1,
      Text: 1,
      Root: 1,
      Lemma: 1,
      PartOfSpeech: 1,
      NominalCase: 1,
    }
  )
    .sort({ SurahId: 1, AyahNo: 1, WordNo: 1, SegmentNo: 1 })
    .lean();

  const byWord = new Map();
  for (const segment of segments) {
    const key = `${segment.SurahId}:${segment.AyahNo}:${segment.WordNo}`;
    if (!byWord.has(key)) byWord.set(key, []);
    byWord.get(key).push(segment);
  }

  const words = [];
  for (const [ref, parts] of byWord) {
    const main = mainSegment(parts);
    if (!main?.Root) continue;
    words.push({
      ref,
      root: main.Root,
      text: parts.map((s) => s.Text ?? '').join(''),
      grammar: { lemma: main.Lemma || null, partOfSpeech: main.PartOfSpeech ?? null },
    });
  }
  return words;
}

async function main() {
  await connectDb();
  const words = await loadWords();
  await ensurePhraseIndex();
  const phraseHits = new Map();
  for (let surahId = 1; surahId <= 114; surahId++) {
    for (let ayahNo = 1; ayahNo <= 300; ayahNo++) {
      const ayahWords = getAyahWords(surahId, ayahNo);
      if (ayahWords.length === 0) break;
      for (const w of ayahWords) {
        const phrase = phraseForWord(surahId, ayahNo, w.wordNo);
        if (phrase) phraseHits.set(`${surahId}:${ayahNo}:${w.wordNo}`, phrase);
      }
    }
  }
  const byRoot = await loadRoots(words);
  for (const phrase of phraseHits.values()) {
    if (byRoot.has(phrase.root)) continue;
    const extra = await loadRoots([{ root: phrase.root }]);
    for (const [root, data] of extra) byRoot.set(root, data);
  }

  const failures = [];
  const ambiguousLemmas = new Map();
  let matched = 0;
  let ambiguousWords = 0;
  let changedWords = 0;
  const feminineLemmas = new Set();

  for (const word of words) {
    const rootData = byRoot.get(word.root);
    if (!rootData) continue;
    const form = matchForm(word, rootData);
    if (!form) continue;
    matched++;

    const rows = rootData.forms.filter((f) => formId(f) === formId(form));
    if (rows.length > 1) {
      failures.push(`${word.ref} ${word.text} marks ${rows.length} rows (${formId(form)})`);
    }
    if (oldMatch(word, rootData) !== form) changedWords++;
    if (!oldMatch(word, rootData)) {
      feminineLemmas.add(`${word.root}|${word.grammar.lemma}`);
    }

    const { spelling, found } = candidatesFor(word, rootData);
    if (found.length < 2) continue;
    ambiguousWords++;
    const key = `${word.root}|${spelling}|${word.grammar.partOfSpeech}`;
    if (!ambiguousLemmas.has(key)) {
      ambiguousLemmas.set(key, { spelling, word, rootData, found, words: 0 });
    }
    ambiguousLemmas.get(key).words++;
  }

  const ties = [];
  for (const entry of ambiguousLemmas.values()) {
    const picked = matchForm(
      { text: entry.spelling, grammar: entry.word.grammar },
      { forms: entry.found }
    );
    if (!picked) continue;
    const scoredEqual = entry.found.filter((f) => f !== picked && sameRank(entry, f, picked));
    if (scoredEqual.length > 0) {
      ties.push(
        `  ${entry.spelling} (${entry.word.grammar.partOfSpeech}, ${entry.words}x) -> ${formId(picked)}` +
          ` over ${scoredEqual.map(formId).join(', ')}`
      );
    }
  }

  const shakur = matchForm(
    { text: 'شَكُورًا', grammar: { lemma: 'شَكُور', partOfSpeech: 'N' } },
    byRoot.get('شكر')
  );
  if (shakur?.arabic !== 'شَكُور') {
    failures.push(`شَكُورًا matched ${shakur?.arabic ?? 'nothing'}, expected شَكُور`);
  }

  const thamara = matchForm(
    { text: 'ثَمَرَةِ', grammar: { lemma: 'ثَمَرَة', partOfSpeech: 'N' } },
    byRoot.get('ثمر')
  );
  if (thamara?.arabic !== 'ثَمَرٌ') {
    failures.push(`ثَمَرَةِ matched ${thamara?.arabic ?? 'nothing'}, expected ثَمَرٌ`);
  }

  // A verb's ـَتْ is the feminine ending, not a ta marbuta.
  const dahikat = matchForm(
    { text: 'ضَحِكَتْ', grammar: { lemma: 'ضَحِكَتْ', partOfSpeech: 'V' } },
    byRoot.get('ضحك')
  );
  if (dahikat?.arabic !== 'ضَحِكَ') {
    failures.push(`ضَحِكَتْ matched ${dahikat?.arabic ?? 'nothing'}, expected ضَحِكَ`);
  }

  // Quran spellings, clitics, plural endings and verb lemmas.
  const expectForm = (root, text, grammar, arabic) => {
    const form = matchForm({ text, grammar }, byRoot.get(root));
    if (form?.arabic?.normalize('NFC') !== arabic.normalize('NFC')) {
      failures.push(`${text} matched ${form?.arabic ?? 'nothing'}, expected ${arabic}`);
    }
  };
  const noun = (lemma, number) => ({ lemma, partOfSpeech: 'N', number });
  const verb = (lemma) => ({ lemma, partOfSpeech: 'V' });
  expectForm('جرم', 'ٱلْمُجْرِمِينَ', noun('مُجْرِم', 3), 'مُجْرِمُون');
  expectForm('جرم', 'ٱلْمُجْرِمِينَ', noun('مُجْرِم'), 'مُجْرِمُون');
  expectForm('بين', 'بَيِّنَٰتٍ', noun('بَيِّنَة', 3), 'بَيِّنَاتٌ');
  expectForm('بين', 'بَيِّنَةٍ', noun('بَيِّنَة', 0), 'بَيِّنَةٌ');
  expectForm('صلو', 'ٱلصَّلَوٰةَ', noun('صَلَوٰة', 0), 'صَلَاة');
  expectForm('أمن', 'لِلْمُؤْمِنِينَ', noun('مُؤْمِن', 3), 'مُؤْمِنُون');
  expectForm('قلب', 'قُلُوبِهِمْ', noun('قَلْب', 3), 'قُلُوب');
  expectForm('عين', 'عَيْنِىٓ', noun('عَيْن', 0), 'عَيْن');
  expectForm('ليل', 'ٱلَّيْلِ', noun('لَيْل', 0), 'اللَّيْل');
  expectForm('قرأ', 'ٱلْقُرْءَانُ', noun('قُرْءان', 0), 'الْقُرْآنُ');
  expectForm('أمن', 'ءَامَنُوا۟', verb('آمَنَ'), 'آمَنَ');
  expectForm('علم', 'يَعْلَمُ', verb('عَلِمَ'), 'عَلِمَ');
  expectForm('حبب', 'يُحِبُّ', verb('أَحْبَبْ'), 'أَحَبَّ');
  expectForm('طوع', 'يَسْتَطِيعُونَ', verb('اسْتَطاعَ'), 'إِسْتَطَاعَ');

  expectForm('نعم', 'ٱلنَّعَمِ', noun('نَعَم', 0), 'نَعَمٌ');

  const meaningOf = (root, arabic) =>
    byRoot
      .get(root)
      ?.forms.find((f) => f.arabic.normalize('NFC') === arabic.normalize('NFC'))?.meanings ?? [];
  if (meaningOf('جرم', 'مُجْرِمُون').length === 0) {
    failures.push('مُجْرِمُون has no meaning; it should borrow مُجْرِم\'s');
  }
  if (!meaningOf('نعم', 'أَنْعَامٌ').some((m) => /cattle/i.test(m))) {
    failures.push(`أَنْعَامٌ meanings ${JSON.stringify(meaningOf('نعم', 'أَنْعَامٌ'))}, expected cattle`);
  }

  // 35 with the roots reachable before the root index; more roots can only add.
  if (feminineLemmas.size < 35) {
    failures.push(
      `${feminineLemmas.size} lemmas matched only by dropping ة, expected at least 35`
    );
  }

  const jahr = byRoot.get('جهر');
  if (jahr?.letters !== 'ج/هـ/ر') {
    failures.push(`جهر resolved to ${jahr?.letters ?? 'nothing'}, expected ج/هـ/ر`);
  }
  const jahratan = matchForm(
    { text: 'جَهْرَةً', grammar: { lemma: 'جَهْرَة', partOfSpeech: 'N' } },
    jahr
  );
  if (jahratan?.arabic !== 'جَهْرَةً') {
    failures.push(`جَهْرَةً matched ${jahratan?.arabic ?? 'nothing'}, expected جَهْرَةً`);
  }

  const spells = (rootData, arabic) => rootData?.forms.some((f) => f.arabic === arabic);
  if (spells(byRoot.get('كلم'), 'مَلَكَ')) {
    failures.push(`كلم resolved to ${byRoot.get('كلم').letters}, which holds the ملك forms`);
  }
  if (!spells(byRoot.get('ملك'), 'مَلَكَ')) {
    failures.push(`ملك resolved to ${byRoot.get('ملك')?.letters ?? 'nothing'}, expected the ملك forms`);
  }

  const expectPhrase = (ref, root, arabic) => {
    const hit = phraseHits.get(ref);
    if (hit?.root !== root || hit?.arabic !== arabic) {
      failures.push(
        `${ref} phrase ${hit ? `${hit.root} ${hit.arabic}` : 'nothing'}, expected ${root} ${arabic}`
      );
    }
  };
  expectPhrase('2:60:12', 'ثني', 'اِثْنَتَا عَشْرَةَ');
  expectPhrase('7:160:3', 'ثني', 'اِثْنَتَا عَشْرَةَ');

  const twelve = byRoot.get('ثني')?.forms.find((f) => f.arabic === 'اِثْنَتَا عَشْرَةَ');
  if (!twelve?.meanings.some((m) => /twelve/i.test(m))) {
    failures.push(
      `اِثْنَتَا عَشْرَةَ meanings ${JSON.stringify(twelve?.meanings ?? [])}, expected twelve`
    );
  }

  const asharaSide = [...phraseHits.entries()].filter(
    ([ref, p]) => p.arabic === 'تِسْعَةَ عَشَرَ' && words.find((w) => w.ref === ref)?.root === 'عشر'
  );
  for (const [ref, p] of asharaSide) {
    if (p.root !== 'عشر') {
      failures.push(`${ref} تِسْعَةَ عَشَرَ on عشر side resolved to ${p.root}, expected عشر`);
    }
  }

  const phraseHitsByForm = new Map();
  for (const phrase of phraseHits.values()) {
    const key = `${phrase.root}|${phrase.arabic}`;
    phraseHitsByForm.set(key, (phraseHitsByForm.get(key) ?? 0) + 1);
  }
  const unusedPhrases = allPhraseForms().filter(
    (form) => !phraseHitsByForm.has(`${form.root}|${form.arabic}`)
  );

  console.log(`phrase words:                    ${phraseHits.size}`);
  console.log(`  distinct phrases matched:      ${phraseHitsByForm.size}`);
  console.log(`  phrase variants never matched: ${unusedPhrases.length}`);
  if (unusedPhrases.length > 0) {
    console.log(
      '  unused: ' + unusedPhrases.map((p) => `${p.root} ${p.arabic}`).join('  ')
    );
  }

  const report = rootIndexReport();
  const missingSegments = report.missing.reduce((sum, m) => sum + m.segments, 0);
  console.log(`corpus roots with a document:    ${report.matched}/${report.corpusRoots}`);
  console.log(`  missing (no document):         ${report.missing.length} roots, ${missingSegments} segments`);
  console.log(`  documents stored reversed:     ${report.reversed.length}`);
  console.log(`  collisions:                    ${report.collisions.length}`);
  console.log(`  docs with no direct corpus root: ${report.unresolved.length}`);
  console.log(
    '  missing roots: ' + report.missing.map((m) => `${m.root}:${m.segments}`).join('  ')
  );
  console.log(
    '  collisions: ' +
      report.collisions.map((c) => `${c.root} kept ${c.kept} over ${c.dropped}`).join('  ')
  );
  console.log('  no direct corpus root: ' + report.unresolved.join('  '));
  console.log('');

  console.log(`words with a root form:          ${words.length}`);
  console.log(`words matched to a form:         ${matched}`);
  console.log(`words whose letters fit 2+ forms: ${ambiguousWords}`);
  console.log(`spellings whose letters fit 2+:  ${ambiguousLemmas.size}`);
  console.log(`  resolved by vowels or POS:     ${ambiguousLemmas.size - ties.length}`);
  console.log(`  fell back to Quran count:      ${ties.length}`);
  console.log(`words whose form changed:        ${changedWords}`);
  console.log(`lemmas matched by dropping ة:   ${feminineLemmas.size}`);
  if (ties.length > 0) {
    console.log('\nCount fallbacks:');
    console.log(ties.join('\n'));
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} failed checks:`);
    console.error(failures.slice(0, 50).join('\n'));
    process.exitCode = 1;
  } else {
    console.log('\nAll checks passed.');
  }
  await mongoose.disconnect();
}

/**
 * Two forms the matcher could only order by count: swapping their counts
 * swaps the pick.
 */
function sameRank(entry, a, b) {
  const word = { text: entry.spelling, grammar: entry.word.grammar };
  const swapped = [
    { ...a, count: Number(b.count) || 0 },
    { ...b, count: Number(a.count) || 0 },
  ];
  const pick = matchForm(word, { forms: swapped });
  return pick === swapped[0];
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
