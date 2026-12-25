import { Router } from 'express';

import { fetchTranslationsForWords, wordKey } from '../../lib/translations.js';
import {
  DEFAULT_SURAH_FILTER,
  fetchMorphologyOrdered,
  QURAN_SURAH_MAX,
  QURAN_SURAH_MIN,
} from '../../lib/morphologyScope.js';

const router = Router();

/** Buckwalter lemma for Musa — mabni prophet name used in this lesson. */
const MUSA_LEMMA_BW = 'muwsaY';
const CASE_ORDER = ['NOM', 'ACC', 'GEN'];

function buildMabniAsmaExamples(records) {
  const byCase = new Map();

  for (const record of records) {
    if (Number(record.SegmentNo) !== 1 || !record.NominalCase) continue;
    if (String(record.LemmaBw || '').trim() !== MUSA_LEMMA_BW) continue;

    const nominalCase = record.NominalCase;
    if (!byCase.has(nominalCase)) {
      byCase.set(nominalCase, {
        surahId: Number(record.SurahId),
        ayahNo: Number(record.AyahNo),
        wordNo: Number(record.WordNo),
        text: record.Text,
        nominalCase,
        lemma: record.LemmaBw,
        lemmaArabic: record.Lemma,
      });
    }
  }

  return CASE_ORDER.filter((caseType) => byCase.has(caseType)).map(
    (caseType) => {
      const instance = byCase.get(caseType);
      return {
        surahId: instance.surahId,
        ayahNo: instance.ayahNo,
        words: [{ wordNo: instance.wordNo }],
        case: caseType,
        text: instance.text,
        lemma: instance.lemma,
        lemmaArabic: instance.lemmaArabic,
        occurrenceMatch: 'exact',
      };
    }
  );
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
    const records = (await fetchMorphologyOrdered(filter)).filter(
      (s) => s.SegmentNo === 1 && s.LemmaBw === MUSA_LEMMA_BW && s.NominalCase
    );

    records.sort((a, b) => {
      if (a.SurahId !== b.SurahId) return a.SurahId - b.SurahId;
      if (a.AyahNo !== b.AyahNo) return a.AyahNo - b.AyahNo;
      if (a.WordNo !== b.WordNo) return a.WordNo - b.WordNo;
      return a.SegmentNo - b.SegmentNo;
    });

    const examples = buildMabniAsmaExamples(records);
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
