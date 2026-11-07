import { FEATURES, RULE_DIMENSIONS } from '../data/curriculum/quizConfig.js';
import { QuizItem, USABLE_ITEM_FILTER } from '../models/QuizItem.js';
import { findCrossPollinated } from './crossPollination.js';
import { ensureMorphologyStore } from './morphologyStore.js';
import { fetchRulePool, resolveCards } from './quizCorpus.js';
import { buildRuleQuestion, ensureQuizItemsForRule, generateItem } from './quizGenerator.js';
import { grammarFor } from './quizGrammar.js';
import { getRuleByKey, RULES } from './ruleCatalog.js';
import { fetchTranslationsForWords, wordKey } from './translations.js';

/**
 * Serves quiz items to the app: a lesson's item map for the inline quiz, and
 * the fixed ten-question practice sitting.
 */

export const PRACTICE_LENGTH = 10;
const PRACTICE_MIX = { weak: 5, fresh: 5 };
/** Cross-pollinated words generated inside one practice request. */
const CROSS_GENERATE_MAX = 2;
const CROSS_TIMEOUT_MS = 25_000;

/** Feature → the rule dimension that asks about it. */
const FEATURE_DIMENSION = {
  plural: 'number',
  dual: 'number',
  feminine: 'gender',
  definite: 'definiteness',
  case: 'case',
};

export function toClientItem(doc) {
  return {
    id: String(doc._id ?? doc.phraseRef),
    phraseRef: doc.phraseRef,
    ruleKey: doc.ruleKey,
    source: doc.source ?? 'lesson',
    pool: doc.pool ?? 'lesson',
    rootKey: doc.rootKey ?? null,
    surahId: doc.surahId,
    ayahNo: doc.ayahNo,
    wordNos: doc.wordNos,
    arabic: doc.arabic,
    words: doc.words ?? [],
    root: doc.root ?? null,
    rootGloss: doc.rootGloss ?? null,
    features: doc.features ?? [],
    relatedRules: doc.relatedRules?.length ? doc.relatedRules : [doc.ruleKey],
    questions: {
      rootMeaning: doc.questions?.rootMeaning ?? null,
      structureMeaning: doc.questions?.structureMeaning ?? null,
      rule: doc.questions?.rule ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Lesson items
// ---------------------------------------------------------------------------

const generating = new Set();

/** Fill a lesson's missing items in the background, once at a time per rule. */
export function generateInBackground(ruleKey) {
  if (!process.env.OPENAI_API_KEY || generating.has(ruleKey)) return false;
  generating.add(ruleKey);
  ensureQuizItemsForRule(ruleKey)
    .then((r) => console.log(`[quiz] background ${ruleKey}: +${r.generated}, ${r.skipped} skipped`))
    .catch((err) => console.warn(`[quiz] background ${ruleKey}: ${err?.message ?? err}`))
    .finally(() => generating.delete(ruleKey));
  return true;
}

/**
 * Grammar questions on a card from earlier finished lessons' dimensions
 * (`dimensions` already excludes the lesson's own).
 */
function reviewRuleQuestions(card, dimensions) {
  if (dimensions.length === 0) return [];
  const withParticle = {
    ...card,
    particle: card.particle ?? String(card.phraseRef).startsWith('particle:'),
  };
  return dimensions
    .map((dimension) => buildRuleQuestion(withParticle, { dimension, target: 'any' }))
    .filter(Boolean);
}

/** Most earlier-lesson words sent with one lesson. */
const EARLIER_WORDS_MAX = 16;
/** Most earlier-lesson words (each a different lemma) per root. */
const EARLIER_PER_ROOT = 2;

function compactRoot(root) {
  const compact = String(root ?? '').replace(/\s/g, '');
  return compact || null;
}
/** Finished lessons whose quiz items have been topped up this process. */
const earlierWarmed = new Set();

/** The latest finished lesson (curriculum order) that taught `dimension`. */
function teachingRule(dimension, doneRules) {
  const done = new Set(doneRules);
  let found = null;
  for (const r of RULES) {
    if (done.has(r.key) && r.quiz?.ruleDimension === dimension) found = r.key;
  }
  return found;
}

/**
 * Words from finished lessons' spare (reserve) pools, as items with
 * `pool: 'earlier'`: a new word to show as a card in this lesson and ask the
 * meaning of. New forms of familiar roots come first — roots this lesson
 * shows, then `knownRoots` — then any other root. A word whose lemma this
 * lesson already shows is skipped (same form, different ending). Each
 * carries `fromRule` and the `card` the app renders.
 */
async function earlierItems(ruleKey, doneRules, lessonLemmas, knownRoots = []) {
  const sources = doneRules.filter((key) => {
    const r = getRuleByKey(key);
    return key !== ruleKey && r && r.quiz?.quizzes !== false && r.status === 'available';
  });
  if (sources.length === 0) return {};

  for (const key of sources) {
    if (earlierWarmed.has(key)) continue;
    earlierWarmed.add(key);
    generateInBackground(key);
  }

  const docs = await QuizItem.find({
    ruleKey: { $in: sources },
    source: 'lesson',
    pool: 'reserve',
    ...USABLE_ITEM_FILTER,
  }).lean();
  const known = new Set(knownRoots.map(compactRoot).filter(Boolean));
  const rank = (root) => (lessonLemmas.has(root) ? 0 : known.has(root) ? 1 : 2);
  const candidates = [];
  for (const doc of shuffle(docs)) {
    const item = toClientItem(doc);
    if (!hasMeaningQuestion(item.questions.structureMeaning) && !hasMeaningQuestion(item.questions.rootMeaning)) {
      continue;
    }
    const root = compactRoot(item.root);
    const lemma = item.words?.[0]?.lemma ?? null;
    if (root && lemma && lessonLemmas.get(root)?.has(lemma)) continue;
    candidates.push({ item, root, lemma, rank: root ? rank(root) : 2 });
  }
  candidates.sort((a, b) => a.rank - b.rank);

  const lemmasByRoot = new Map();
  const picked = [];
  for (const { item, root, lemma } of candidates) {
    if (picked.length >= EARLIER_WORDS_MAX) break;
    const key = root ?? item.rootKey ?? item.phraseRef;
    const lemmas = lemmasByRoot.get(key) ?? new Set();
    if (lemmas.size >= EARLIER_PER_ROOT || lemmas.has(lemma ?? item.phraseRef)) continue;
    lemmas.add(lemma ?? item.phraseRef);
    lemmasByRoot.set(key, lemmas);
    picked.push(item);
  }

  const refs = picked.flatMap((item) =>
    item.wordNos.map((wordNo) => ({ surahId: item.surahId, ayahNo: item.ayahNo, wordNo }))
  );
  const translationMap = await fetchTranslationsForWords(refs);
  const out = {};
  for (const item of picked) {
    const translations = item.wordNos.map(
      (wordNo) => translationMap.get(wordKey(item.surahId, item.ayahNo, wordNo)) ?? null
    );
    out[item.phraseRef] = {
      ...item,
      pool: 'earlier',
      fromRule: item.ruleKey,
      questions: { ...item.questions, rule: null },
      card: {
        phraseRef: item.phraseRef,
        surahId: item.surahId,
        ayahNo: item.ayahNo,
        words: item.wordNos.map((wordNo, i) => ({
          wordNo,
          text: item.words?.[i]?.text ?? null,
        })),
        translations: translations.length === 1 ? translations[0] : translations,
        lemma: item.words?.[0]?.lemma ?? null,
      },
    };
  }
  return out;
}

/**
 * `{ items: { [phraseRef]: item }, pending }` for every card of a lesson.
 * Cards without a generated item still get a rule question (it needs no
 * model), so a lesson is always quizzable. `doneRules` are the learner's
 * finished lessons: each item also carries `questions.reviewRules`, grammar
 * questions on the dimensions those lessons taught (never i'raab, which is
 * recognised but not yet taught well enough to test), and `items` gains
 * `pool: 'earlier'` words from those lessons' spare pools, favouring new
 * forms of this lesson's roots and of `knownRoots`.
 */
export async function lessonItems(ruleKey, doneRules = [], { knownRoots = [] } = {}) {
  const rule = getRuleByKey(ruleKey);
  if (rule?.quiz?.quizzes === false) return { items: {}, pending: false, missing: 0 };
  const [docs, pool] = await Promise.all([
    QuizItem.find({ ruleKey, ...USABLE_ITEM_FILTER }).lean(),
    fetchRulePool(ruleKey),
  ]);
  const byRef = new Map(docs.map((d) => [d.phraseRef, d]));
  const asksRule = Boolean(rule?.quiz?.ruleDimension);
  const earlierDone = doneRules.filter((key) => key !== ruleKey);
  const reviewDims = unlockedDimensions(earlierDone).filter(
    (d) => d !== rule?.quiz?.ruleDimension && d !== 'case'
  );
  const items = {};
  let missing = 0;
  const withReview = (item, card) => {
    const reviewRules = reviewRuleQuestions(card, reviewDims).map((q) => ({
      ...q,
      fromRule: teachingRule(q.dimension, earlierDone),
    }));
    if (reviewRules.length > 0) item.questions = { ...item.questions, reviewRules };
    return item;
  };
  for (const card of pool) {
    const doc = byRef.get(card.phraseRef);
    if (doc) {
      const item = { ...toClientItem(doc), pool: card.pool };
      if (!asksRule) item.questions = { ...item.questions, rule: null };
      items[card.phraseRef] = withReview(item, card);
      continue;
    }
    missing += 1;
    if (!asksRule) continue;
    const ruleQuestion = buildRuleQuestion(card, {
      dimension: rule?.quiz?.ruleDimension,
      target: rule?.quiz?.ruleTarget,
      options: rule?.quiz?.ruleOptions,
    });
    if (!ruleQuestion) continue;
    items[card.phraseRef] = withReview(
      toClientItem({
        phraseRef: card.phraseRef,
        ruleKey,
        pool: card.pool,
        rootKey: card.rootKey,
        surahId: card.surahId,
        ayahNo: card.ayahNo,
        wordNos: card.wordNos,
        arabic: card.arabic,
        words: card.words.map(({ grammar, ...w }) => w),
        root: card.root,
        questions: { rule: ruleQuestion },
      }),
      card
    );
  }
  const lessonLemmas = new Map();
  for (const card of pool) {
    for (const word of card.words ?? []) {
      const root = compactRoot(word.root);
      if (!root) continue;
      if (!lessonLemmas.has(root)) lessonLemmas.set(root, new Set());
      if (word.lemma) lessonLemmas.get(root).add(word.lemma);
    }
  }
  try {
    Object.assign(items, await earlierItems(ruleKey, earlierDone, lessonLemmas, knownRoots));
  } catch (err) {
    console.warn(`[quiz] earlier words for ${ruleKey}: ${err?.message ?? err}`);
  }
  const pending = missing > 0 && generateInBackground(ruleKey);
  return { items, pending: pending || generating.has(ruleKey), missing };
}

// ---------------------------------------------------------------------------
// Practice
// ---------------------------------------------------------------------------

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Dimensions the learner has met: every finished lesson's rule axis. */
function unlockedDimensions(completedRules) {
  const done = new Set(completedRules);
  return [
    ...new Set(
      RULES.filter((r) => done.has(r.key))
        .map((r) => r.quiz?.ruleDimension)
        .filter(Boolean)
    ),
  ];
}

/** A rule question on any unlocked dimension the item's words can answer. */
function cumulativeRuleQuestion(item, dimensions, prefer = []) {
  const card = {
    phraseRef: item.phraseRef,
    arabic: item.arabic,
    particle: String(item.phraseRef).startsWith('particle:'),
    words: item.words.map((w) => ({
      ...w,
      grammar: grammarFor(item.surahId, item.ayahNo, w.wordNo),
    })),
  };
  const order = [...prefer.filter((d) => dimensions.includes(d)), ...shuffle(dimensions)];
  for (const dimension of order) {
    const q = buildRuleQuestion(card, { dimension, target: 'any' });
    if (q) return q;
  }
  return item.questions.rule;
}

function question(kind, type, item, extra = {}) {
  return { kind, type, item, ...extra };
}

/**
 * Lessons whose ending does not show i'raab (mansub and majrur look the
 * same, or the ending never changes). Their words are never asked which
 * case they are in.
 */
const NO_CASE_LESSONS = new Set(['ghair-munsarif', 'mabni-asma']);

/**
 * Practice only asks i'raab about the How Nouns Change words themselves;
 * elsewhere the learner can't yet tell the case from the ending.
 */
const CASE_PRACTICE_LESSONS = new Set(['tanween-irab']);

function asksCase(item) {
  return CASE_PRACTICE_LESSONS.has(item.ruleKey) && !NO_CASE_LESSONS.has(item.ruleKey);
}

function forPractice(item) {
  if (asksCase(item) || item.questions.rule?.dimension !== 'case') return item;
  return { ...item, questions: { ...item.questions, rule: null } };
}

function dimensionsFor(item, dimensions) {
  if (asksCase(item)) return dimensions;
  return dimensions.filter((d) => d !== 'case');
}

function hasMeaningQuestion(q) {
  return Boolean(q?.correct && q.distractors?.length >= 3);
}

/**
 * The question after a new word's example card. The card already shows the
 * meaning, so never the root meaning: the form's meaning, or grammar from
 * any finished lesson. Null when the word supports neither.
 */
function newWordQuestion(item, dimensions) {
  const candidates = [];
  if (hasMeaningQuestion(item.questions.structureMeaning)) {
    candidates.push(() => question('new', 'structureMeaning', item));
  }
  const dims = dimensionsFor(item, dimensions);
  if (dims.length > 0) {
    candidates.push(() => {
      const rule = cumulativeRuleQuestion(item, dims);
      return rule ? question('new', 'rule', { ...item, questions: { ...item.questions, rule } }) : null;
    });
  }
  for (const make of shuffle(candidates)) {
    const q = make();
    if (q) return q;
  }
  return null;
}

/** A meaning question to ask when i'raab was the only rule question available. */
function meaningInstead(item) {
  if (item.questions.structureMeaning) return 'structureMeaning';
  if (item.questions.rootMeaning) return 'rootMeaning';
  return null;
}

/**
 * The practice sitting: about five weak items and five fresh words
 * (cross-pollinated first, then new roots from finished lessons' reserves).
 * Short supply in one bucket is filled from review, then the other bucket.
 */
export async function buildPractice({
  completedRules,
  knownRoots,
  weak = {},
  seenRefs = [],
  recentIds = [],
}) {
  const done = completedRules.filter((key) => getRuleByKey(key));
  if (done.length === 0) return { questions: [] };
  await ensureMorphologyStore();

  const quizzed = done.filter((key) => getRuleByKey(key)?.quiz?.quizzes !== false);
  const docs = await QuizItem.find({
    source: 'lesson',
    ruleKey: { $in: quizzed },
    ...USABLE_ITEM_FILTER,
  }).lean();
  const items = docs.map((doc) => forPractice(toClientItem(doc)));
  const known = new Set(knownRoots);
  const seen = new Set(seenRefs);
  const recent = new Set(recentIds);
  const dimensions = unlockedDimensions(done);
  const weakRoots = new Set(weak.roots ?? []);
  const weakStructures = new Set(weak.structures ?? []);
  const weakRules = (weak.rules ?? []).filter((d) => RULE_DIMENSIONS[d]);

  const reviewable = items.filter(
    (i) => i.pool === 'lesson' || seen.has(i.phraseRef) || (i.root && known.has(i.root))
  );
  const used = new Set();
  const usedRoots = new Set();
  const out = [];
  const take = (q) => {
    used.add(q.item.phraseRef);
    if (q.item.root) usedRoots.add(q.item.root);
    out.push(q);
  };
  const available = (i) => !used.has(i.phraseRef) && !(i.root && usedRoots.has(i.root));
  const freshFirst = (list) => [
    ...shuffle(list.filter((i) => !recent.has(i.id))),
    ...shuffle(list.filter((i) => recent.has(i.id))),
  ];

  // Weak: roots, then structures, then rule dimensions, round-robin.
  const weakQueues = [
    freshFirst(reviewable.filter((i) => i.root && weakRoots.has(i.root) && i.questions.rootMeaning))
      .map((i) => question('weak', 'rootMeaning', i)),
    freshFirst(
      reviewable.filter(
        (i) => i.questions.structureMeaning && i.relatedRules.some((r) => weakStructures.has(r))
      )
    ).map((i) => question('weak', 'structureMeaning', i)),
    ...weakRules.map((dimension) =>
      freshFirst(reviewable).map((i) => question('weak', 'rule', i, { dimension }))
    ),
  ];
  let weakTaken = 0;
  for (let round = 0; weakTaken < PRACTICE_MIX.weak && round < 20; round += 1) {
    let progressed = false;
    for (const queue of weakQueues) {
      if (weakTaken >= PRACTICE_MIX.weak) break;
      while (queue.length > 0) {
        const q = queue.shift();
        if (!available(q.item)) continue;
        if (q.type === 'rule') {
          const dims = dimensionsFor(q.item, dimensions);
          if (!dims.includes(q.dimension)) continue;
          const rule = cumulativeRuleQuestion(q.item, dims, [q.dimension]);
          if (!rule || rule.dimension !== q.dimension) continue;
          q.item = { ...q.item, questions: { ...q.item.questions, rule } };
        }
        take(q);
        weakTaken += 1;
        progressed = true;
        break;
      }
    }
    if (!progressed) break;
  }

  // Fresh: cross-pollinated words, then new roots from reserves.
  const fresh = [];
  try {
    const cross = await withTimeout(
      crossPollinatedItems({ completedRules: done, knownRoots, seenRefs, weakRoots: [...weakRoots] }),
      CROSS_TIMEOUT_MS
    );
    for (const item of cross ?? []) fresh.push(question('cross', 'structureMeaning', item));
  } catch (err) {
    console.warn(`[quiz] cross-pollination: ${err?.message ?? err}`);
  }
  const newRootItems = freshFirst(items.filter((i) => i.root && !known.has(i.root))).sort(
    (a, b) => (a.pool === b.pool ? 0 : a.pool === 'reserve' ? -1 : 1)
  );
  for (const item of newRootItems) {
    if (fresh.length >= PRACTICE_LENGTH) break;
    const q = newWordQuestion(item, dimensions);
    if (q) fresh.push(q);
  }

  let freshTaken = 0;
  for (const q of fresh) {
    if (freshTaken >= PRACTICE_MIX.fresh) break;
    if (!available(q.item)) continue;
    take(q);
    freshTaken += 1;
  }

  // Anything reviewable to reach the full length.
  const types = ['rootMeaning', 'structureMeaning', 'rule'];
  const reviewPick = (list, kind, limit) => {
    let n = 0;
    for (const item of list) {
      if (n >= limit || out.length >= PRACTICE_LENGTH) break;
      if (!available(item)) continue;
      const options = types.filter((t) => item.questions[t] || t === 'rule');
      const type = options[Math.floor(Math.random() * options.length)];
      if (type === 'rule') {
        const rule = cumulativeRuleQuestion(item, dimensionsFor(item, dimensions));
        if (rule) {
          take(question(kind, 'rule', { ...item, questions: { ...item.questions, rule } }));
        } else {
          const meaning = meaningInstead(item);
          if (!meaning) continue;
          take(question(kind, meaning, item));
        }
      } else {
        take(question(kind, type, item));
      }
      n += 1;
    }
  };
  reviewPick(freshFirst(reviewable), 'review', PRACTICE_LENGTH);
  for (const q of fresh) {
    if (out.length >= PRACTICE_LENGTH) break;
    if (available(q.item)) take(q);
  }

  return { questions: shuffleKeepingFreshSpread(out) };
}

/** Shuffle, but keep fresh words out of the first slot so a sitting opens on review. */
function shuffleKeepingFreshSpread(list) {
  const out = shuffle(list);
  const firstReview = out.findIndex((q) => q.kind !== 'new' && q.kind !== 'cross');
  if (firstReview > 0) [out[0], out[firstReview]] = [out[firstReview], out[0]];
  return out;
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

/** Cached or freshly generated items for cross-pollinated words. */
async function crossPollinatedItems({ completedRules, knownRoots, seenRefs, weakRoots }) {
  const words = await findCrossPollinated({
    completedRules,
    knownRoots,
    seenPhraseRefs: seenRefs,
    weakRoots,
    count: PRACTICE_MIX.fresh + 2,
  });
  if (words.length === 0) return [];

  const cached = await QuizItem.find({
    ruleKey: 'practice',
    phraseRef: { $in: words.map((w) => w.phraseRef) },
    ...USABLE_ITEM_FILTER,
  }).lean();
  const byRef = new Map(cached.map((d) => [d.phraseRef, d]));
  const toGenerate = words.filter((w) => !byRef.has(w.phraseRef)).slice(0, CROSS_GENERATE_MAX);

  if (toGenerate.length > 0 && process.env.OPENAI_API_KEY) {
    const cards = await resolveCards(
      toGenerate.map((w) => ({
        phraseRef: w.phraseRef,
        rootKey: `root:${w.root}`,
        pool: 'practice',
        surahId: w.surahId,
        ayahNo: w.ayahNo,
        refs: [{ surahId: w.surahId, ayahNo: w.ayahNo, wordNo: w.wordNo }],
        particle: false,
      }))
    );
    const generated = await Promise.all(
      cards.map((card) => {
        const word = toGenerate.find((w) => w.phraseRef === card.phraseRef);
        const featureNames = word.features.map((f) => FEATURES[f] ?? f).join(', ');
        const dimension =
          FEATURE_DIMENSION[word.features.find((f) => f !== 'case' && FEATURE_DIMENSION[f])] ??
          'case';
        return generateItem(card, {
          ruleKey: 'practice',
          source: 'practice',
          pool: 'practice',
          relatedRules: word.relatedRules,
          lessonLine:
            `Practice word the learner has never seen. It combines things learned in separate lessons: ${featureNames}.\n` +
            'Structure distractors should change exactly those features (e.g. definite vs indefinite, plural vs singular vs dual).',
          rule: { dimension, target: 'first' },
          poolRoots: knownRoots,
        }).catch((err) => {
          console.warn(`[quiz] practice ${card.phraseRef}: ${err?.message ?? err}`);
          return null;
        });
      })
    );
    for (const doc of generated) if (doc) byRef.set(doc.phraseRef, doc);
  }

  return words
    .map((w) => byRef.get(w.phraseRef))
    .filter((d) => d?.questions?.structureMeaning)
    .map(toClientItem);
}
