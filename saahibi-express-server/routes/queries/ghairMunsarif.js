import { Router } from 'express';

import { fetchTranslationsForWords, wordKey } from '../../lib/translations.js';
import {
  DEFAULT_SURAH_FILTER,
  fetchMorphologyOrdered,
  QURAN_SURAH_MAX,
  QURAN_SURAH_MIN,
} from '../../lib/morphologyScope.js';

const router = Router();

/** Buckwalter lemmas for Adam and Ibrahim (ghair munsarif prophet names). */
const GHAIR_MUNSARIF_LEMMAS = ['A^dam', '<iborAhiym'];
const CASE_ORDER = ['NOM', 'ACC', 'GEN'];

function buildGhairMunsarifExamples(records) {
  const byLemma = new Map();

  for (const record of records) {
    if (Number(record.SegmentNo) !== 1 || !record.NominalCase) continue;

    const lemma = String(record.LemmaBw || '').trim();
    if (!GHAIR_MUNSARIF_LEMMAS.includes(lemma)) continue;

    if (!byLemma.has(lemma)) {
      byLemma.set(lemma, {
        lemmaArabic: record.Lemma,
        byCase: new Map(),
      });
    }

    const bucket = byLemma.get(lemma);
    const nominalCase = record.NominalCase;
    if (!bucket.byCase.has(nominalCase)) {
      bucket.byCase.set(nominalCase, {
        surahId: Number(record.SurahId),
        ayahNo: Number(record.AyahNo),
        wordNo: Number(record.WordNo),
        text: record.Text,
        nominalCase,
        lemma,
        lemmaArabic: record.Lemma,
      });
    }
  }

  const examples = [];
  for (const lemma of GHAIR_MUNSARIF_LEMMAS) {
    const bucket = byLemma.get(lemma);
    if (!bucket) continue;
    for (const caseType of CASE_ORDER) {
      const instance = bucket.byCase.get(caseType);
      if (!instance) continue;
      examples.push({
        surahId: instance.surahId,
        ayahNo: instance.ayahNo,
        words: [{ wordNo: instance.wordNo }],
        case: caseType,
        text: instance.text,
        lemma: instance.lemma,
        lemmaArabic: instance.lemmaArabic,
        occurrenceMatch: 'exact',
      });
    }
  }

  return examples;
}

router.get('/', async (req, res, next) => {
  try {
    const filter = { SurahId: DEFAULT_SURAH_FILTER };
    if (req.query.surah != null && req.query.surah !== '') {
      const s = Number(req.query.surah);
      if (!Number.isFinite(s)) {
        res.status(400).json({ error: 'Invalid surah filter' });
        return;
      }
      if (s < QURAN_SURAH_MIN || s > QURAN_SURAH_MAX) {
        res.status(400).json({
          error: `Surah filter must be between ${QURAN_SURAH_MIN} and ${QURAN_SURAH_MAX}`,
        });
        return;
      }
      filter.SurahId = s;
    }
    const rawLimit = Number(req.query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.floor(rawLimit)
        : Number.POSITIVE_INFINITY;
    const records = (await fetchMorphologyOrdered(filter)).filter(
      (s) =>
        s.SegmentNo === 1 &&
        GHAIR_MUNSARIF_LEMMAS.includes(s.LemmaBw) &&
        s.NominalCase
    );

    records.sort((a, b) => {
      if (a.SurahId !== b.SurahId) return a.SurahId - b.SurahId;
      if (a.AyahNo !== b.AyahNo) return a.AyahNo - b.AyahNo;
      if (a.WordNo !== b.WordNo) return a.WordNo - b.WordNo;
      return a.SegmentNo - b.SegmentNo;
    });

    const examples = buildGhairMunsarifExamples(records);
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
