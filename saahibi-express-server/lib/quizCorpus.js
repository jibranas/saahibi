import { fetchAyahTranslations, ayahTranslationKey } from './ayahTranslations.js';
import { ensureMorphologyStore } from './morphologyStore.js';
import { grammarFor } from './quizGrammar.js';
import { ensureCorpus, getAyahWords, getWordText } from './quranCorpus.js';
import { getRuleByKey, getRuleEndpoint } from './ruleCatalog.js';
import { fetchTranslationsForWords, wordKey } from './translations.js';

/**
 * The cards a lesson can quiz on: the root-capped `examples` the learner sees
 * plus the `reserve` the inline quiz pulls from for extra practice.
 *
 * Cards are read back through the lesson's own `/api/queries/...` endpoint so
 * the quiz sees exactly what the app sees — hidden examples dropped, phrases
 * de-duplicated, and the same `phraseRef` the app will look items up by.
 */

function serverBaseUrl() {
  const port = Number(process.env.PORT) || 3000;
  return `http://127.0.0.1:${port}`;
}

function pickTranslationText(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(pickTranslationText).filter(Boolean).join(' ') || null;
  if (typeof value !== 'object') return null;
  if (value.en) return value.en;
  const first = Object.values(value).find((v) => v != null && v !== '');
  return typeof first === 'string' ? first : null;
}

function refsOf(example, pattern) {
  if (example && example.surahId != null && example.ayahNo != null) {
    const refs = (Array.isArray(example.words) ? example.words : [])
      .map((w) => w?.wordNo)
      .filter((n) => n != null)
      .map((wordNo) => ({
        surahId: Number(example.surahId),
        ayahNo: Number(example.ayahNo),
        wordNo: Number(wordNo),
      }));
    if (refs.length > 0) return refs;
  }
  if (pattern && typeof pattern === 'object') {
    const refs = [];
    for (const side of Object.values(pattern)) {
      if (!side || typeof side !== 'object' || Array.isArray(side)) continue;
      if (side.surahId == null || side.ayahNo == null || side.wordNo == null) continue;
      refs.push({
        surahId: Number(side.surahId),
        ayahNo: Number(side.ayahNo),
        wordNo: Number(side.wordNo),
      });
    }
    if (refs.length > 0) return refs;
  }
  return null;
}

async function fetchLessonPayload(ruleKey, { baseUrl, allRoots = false } = {}) {
  const endpoint = getRuleEndpoint(ruleKey);
  if (!endpoint) throw new Error(`Unknown rule: ${ruleKey}`);
  const url = new URL(endpoint, baseUrl ?? serverBaseUrl());
  if (allRoots) url.searchParams.set('allRoots', '1');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Lesson ${ruleKey} failed (${res.status})`);
  return res.json();
}

/**
 * Resolve word refs to everything the generator needs. `particle` cards keep
 * the particle text and gloss the lesson shows instead of the host word.
 */
export async function resolveCards(rawCards) {
  await Promise.all([ensureMorphologyStore(), ensureCorpus()]);
  const allRefs = rawCards.flatMap((c) => c.refs);
  const [glosses, ayahTranslations] = await Promise.all([
    fetchTranslationsForWords(allRefs),
    fetchAyahTranslations(rawCards.map((c) => ({ surahId: c.surahId, ayahNo: c.ayahNo }))),
  ]);

  const out = [];
  for (const card of rawCards) {
    const words = [];
    for (const ref of card.refs) {
      const text = getWordText(ref.surahId, ref.ayahNo, ref.wordNo);
      if (!text) {
        words.length = 0;
        break;
      }
      const grammar = grammarFor(ref.surahId, ref.ayahNo, ref.wordNo);
      words.push({
        wordNo: ref.wordNo,
        text,
        gloss: pickTranslationText(glosses.get(wordKey(ref.surahId, ref.ayahNo, ref.wordNo))),
        lemma: grammar?.lemma ?? null,
        root: grammar?.root ?? null,
        partOfSpeech: grammar?.partOfSpeech ?? null,
        grammar,
      });
    }
    if (words.length === 0) continue;

    const rooted = card.particle ? null : words.find((w) => w.root);
    out.push({
      ...card,
      wordNos: card.refs.map((r) => r.wordNo),
      arabic: card.particle ? card.text : words.map((w) => w.text).join(' '),
      particleGloss: card.particle ? card.gloss : null,
      words,
      root: rooted?.root ?? null,
      ayahText: getAyahWords(card.surahId, card.ayahNo)
        .map((w) => w.text)
        .join(' '),
      ayahTranslation:
        ayahTranslations.get(ayahTranslationKey(card.surahId, card.ayahNo)) ?? null,
    });
  }
  return out;
}

/**
 * Every quizzable card of a lesson. Returns `[{ phraseRef, rootKey, pool:
 * 'lesson'|'reserve', surahId, ayahNo, wordNos, arabic, words, root, ... }]`.
 */
export async function fetchRulePool(ruleKey, { baseUrl } = {}) {
  const rule = getRuleByKey(ruleKey);
  if (!rule || rule.status !== 'available' || !rule.endpoint) return [];

  const payload = await fetchLessonPayload(ruleKey, { baseUrl });
  return resolveCards(rawCardsOf(cappedSections(payload)));
}

function cappedSections(payload) {
  return [
    ['lesson', payload?.examples ?? [], payload?.patterns ?? []],
    ['reserve', payload?.reserve ?? [], payload?.reservePatterns ?? []],
  ];
}

/** Unresolved cards from `[pool, examples, patterns]` sections, one per phraseRef. */
function rawCardsOf(sections, skip = new Set()) {
  const raw = [];
  const seen = new Set(skip);
  for (const [pool, examples, patterns] of sections) {
    const length = Math.max(examples.length, patterns.length);
    for (let i = 0; i < length; i += 1) {
      const example = examples[i];
      const pattern = patterns[i];
      if (example?.noQuranExample) continue;
      const phraseRef = example?.phraseRef ?? pattern?.phraseRef;
      if (!phraseRef || seen.has(phraseRef)) continue;
      const refs = refsOf(example, pattern);
      if (!refs) continue;
      const { surahId, ayahNo } = refs[0];
      if (refs.some((r) => r.surahId !== surahId || r.ayahNo !== ayahNo)) continue;
      seen.add(phraseRef);
      raw.push({
        phraseRef,
        rootKey: example?.rootKey ?? pattern?.rootKey ?? null,
        pool,
        surahId,
        ayahNo,
        refs: [...refs].sort((a, b) => a.wordNo - b.wordNo),
        particle: Boolean(example?.particleKey),
        text: example?.text ?? null,
        gloss: example?.particleKey ? pickTranslationText(example.translations) : null,
      });
    }
  }
  return raw;
}

const EXTRAS_TTL_MS = 60 * 60 * 1000;
const extrasCache = new Map();

/**
 * The lesson query's matches past the root cap (`?allRoots=1`): Quran words
 * that fit the lesson but are neither shown nor in its reserve. Unresolved
 * (a full query can be thousands of words) but with `root` and `lemma` from
 * the morphology, so callers can pick before resolving. Particle cards are
 * left out. Cached per lesson for an hour.
 */
export function fetchRuleExtras(ruleKey, { baseUrl } = {}) {
  const hit = extrasCache.get(ruleKey);
  if (hit && Date.now() - hit.at < EXTRAS_TTL_MS) return hit.promise;
  const promise = (async () => {
    const rule = getRuleByKey(ruleKey);
    if (!rule || rule.status !== 'available' || !rule.endpoint) return [];
    const [capped, all] = await Promise.all([
      fetchLessonPayload(ruleKey, { baseUrl }),
      fetchLessonPayload(ruleKey, { baseUrl, allRoots: true }),
    ]);
    await ensureMorphologyStore();
    const taken = new Set(rawCardsOf(cappedSections(capped)).map((c) => c.phraseRef));
    const extras = rawCardsOf([['extra', all?.examples ?? [], all?.patterns ?? []]], taken);
    return extras
      .filter((card) => !card.particle)
      .map((card) => {
        const grammar = card.refs
          .map((r) => grammarFor(r.surahId, r.ayahNo, r.wordNo))
          .find((g) => g?.root);
        return { ...card, root: grammar?.root ?? null, lemma: grammar?.lemma ?? null };
      })
      .filter((card) => card.root);
  })();
  extrasCache.set(ruleKey, { at: Date.now(), promise });
  promise.catch(() => extrasCache.delete(ruleKey));
  return promise;
}

/** The ayah's Arabic. */
export async function ayahTextFor(surahId, ayahNo) {
  await ensureCorpus();
  return getAyahWords(surahId, ayahNo)
    .map((w) => w.text)
    .join(' ');
}
