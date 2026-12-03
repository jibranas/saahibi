import { Router } from 'express';

import { isDbConnected } from '../../db.js';
import { fetchTranslationsForWords, wordKey } from '../../lib/translations.js';
import {
  DEFAULT_SURAH_FILTER,
  fetchMorphologyOrdered,
  QURAN_SURAH_MAX,
  QURAN_SURAH_MIN,
} from '../../lib/morphologyScope.js';

const router = Router();

function wordKeyStr(record) {
  return `${record.SurahId}-${record.AyahNo}-${record.WordNo}`;
}

function isArticleSegment(record) {
  return (
    record.LemmaBw === 'Al' || record.TextBw === '{lo' || record.TextBw === 'Al'
  );
}

/**
 * Words carrying ال — either as a prefix segment, or as a standalone ٱلْ word
 * right before them. A word that merely starts with ال (ٱلْوَصِيَّةِ) does not
 * make the next word definite.
 */
function collectDefiniteWordKeys(records) {
  const segmentsByWord = new Map();
  for (const record of records) {
    const key = wordKeyStr(record);
    if (!segmentsByWord.has(key)) segmentsByWord.set(key, []);
    segmentsByWord.get(key).push(record);
  }

  const definite = new Set();
  for (const [key, segments] of segmentsByWord) {
    if (!segments.some((s) => String(s.PrefixType || '').includes('DET'))) continue;
    definite.add(key);
    if (segments.every(isArticleSegment)) {
      const [s, a, w] = key.split('-').map(Number);
      definite.add(`${s}-${a}-${w + 1}`);
    }
  }

  return definite;
}

function isOpenState(state) {
  return state === 'INDEF' || state === '' || state == null;
}

/** `attestedCases` is how many of NOM/ACC/GEN the word's lemma has in the Quran. */
function attestedExample(instance, attestedCases) {
  return {
    surahId: instance.surahId,
    ayahNo: instance.ayahNo,
    words: [{ wordNo: instance.wordNo }],
    case: instance.nominalCase,
    text: instance.text,
    lemma: instance.lemma,
    lemmaArabic: instance.lemmaArabic,
    gender: instance.gender ?? null,
    occurrenceMatch: 'exact',
    attestedCases,
  };
}

function buildDualNounsIntroExamples(records) {
  const definiteWords = collectDefiniteWordKeys(records);
  const wordCases = new Map();
  const wordExamples = new Map();
  const seenTexts = new Map();

  for (const record of records) {
    const key = wordKeyStr(record);
    const bw = String(record.TextBw || '');
    const nominalCase = record.NominalCase;
    const isNomForm = /Ani$/.test(bw);
    const isObliqueForm = /ayoni$/.test(bw);

    if (
      record.PartOfSpeech === 'N' &&
      Number(record.Person) === 0 &&
      Number(record.SegmentNo) === 1 &&
      Number(record.Number) === 2 &&
      record.NominalCase &&
      isOpenState(record.NominalState) &&
      record.LemmaBw &&
      !definiteWords.has(key) &&
      ((nominalCase === 'NOM' && isNomForm) ||
        ((nominalCase === 'ACC' || nominalCase === 'GEN') && isObliqueForm))
    ) {
      const lemma = record.LemmaBw;
      const text = record.Text;

      if (!wordCases.has(lemma)) {
        wordCases.set(lemma, new Set());
        wordExamples.set(lemma, []);
        seenTexts.set(lemma, new Set());
      }

      if (!seenTexts.get(lemma).has(`${nominalCase}:${text}`)) {
        wordCases.get(lemma).add(nominalCase);
        wordExamples.get(lemma).push({
          surahId: Number(record.SurahId),
          ayahNo: Number(record.AyahNo),
          wordNo: Number(record.WordNo),
          text,
          nominalCase,
          lemma: record.LemmaBw,
          lemmaArabic: record.Lemma,
          gender:
            record.Gender != null && record.Gender !== ''
              ? Number(record.Gender)
              : null,
        });
        seenTexts.get(lemma).add(`${nominalCase}:${text}`);
      }
    }
  }

  const rankedLemmas = Array.from(wordCases.entries())
    .filter(([, cases]) => cases.size >= 1)
    .sort((a, b) => {
      const sizeDiff = b[1].size - a[1].size;
      if (sizeDiff !== 0) return sizeDiff;
      return a[0].localeCompare(b[0]);
    })
    .map(([lemma]) => lemma);

  // Only Quran-attested forms: a state the Quran lacks for a word is skipped.
  return rankedLemmas.flatMap((lemma) => {
    const wordInstances = wordExamples.get(lemma);
    const attestedCases = wordCases.get(lemma).size;
    return ['NOM', 'ACC', 'GEN']
      .map((caseType) => wordInstances.find((w) => w.nominalCase === caseType))
      .filter(Boolean)
      .map((instance) => attestedExample(instance, attestedCases));
  });
}

router.get('/', async (req, res, next) => {
  try {
    if (!isDbConnected()) {
      res.status(503).json({ error: 'Database not connected' });
      return;
    }

    const filter = { SurahId: DEFAULT_SURAH_FILTER };
    if (req.query.surah != null && req.query.surah !== '') {
      const s = Number(req.query.surah);
      if (!Number.isFinite(s)) {
        res.status(400).json({ error: 'Invalid surah filter' });
        return;
      }
      if (s < QURAN_SURAH_MIN || s > QURAN_SURAH_MAX) {
        res.status(400).json({ error: 'Surah filter must be between 1 and 114' });
        return;
      }
      filter.SurahId = s;
    }
    const rawLimit = Number(req.query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.floor(rawLimit)
        : Number.POSITIVE_INFINITY;
    const records = await fetchMorphologyOrdered(filter);

    const examples = buildDualNounsIntroExamples(records);
    const limited = examples.slice(0, limit);

    const wordRefs = limited.map((ex) => ({
      surahId: ex.surahId,
      ayahNo: ex.ayahNo,
      wordNo: ex.words?.[0]?.wordNo,
    }));
    const translationMap = await fetchTranslationsForWords(wordRefs);
    for (const ex of limited) {
      const wn = ex.words?.[0]?.wordNo;
      ex.translations =
        translationMap.get(wordKey(ex.surahId, ex.ayahNo, wn)) || null;
    }

    res.json({
      count: limited.length,
      totalMatches: examples.length,
      scannedSegments: records.length,
      limit,
      examples: limited,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
