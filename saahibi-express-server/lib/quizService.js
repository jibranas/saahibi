import { FEATURES, RULE_DIMENSIONS } from '../data/curriculum/quizConfig.js';
import { isCurrentItem, QuizItem, USABLE_ITEM_FILTER } from '../models/QuizItem.js';
import { findCrossPollinated } from './crossPollination.js';
import { ensureMorphologyStore } from './morphologyStore.js';
import { fetchRuleExtras, fetchRulePool, resolveCards } from './quizCorpus.js';
import { normalizeArabic } from './quranCorpus.js';
import {
  buildRuleQuestion,
  ensureQuizItemsForRule,
  generateItem,
  lessonContext,
} from './quizGenerator.js';
import { grammarFor } from './quizGrammar.js';
import { getRuleByKey, RULES } from './ruleCatalog.js';

/**
 * Serves quiz items to the app: a lesson's item map for the inline quiz, and
 * the fixed ten-question practice sitting.
 */

export const PRACTICE_LENGTH = 10;
const PRACTICE_MIX = { weak: 3, fresh: 7 };
/** Cross-pollinated words generated inside one practice request. */
const CROSS_GENERATE_MAX = 2;
const CROSS_TIMEOUT_MS = 25_000;
/** Lesson words past the root cap generated inside one practice request... */
const EXTRA_GENERATE_MAX = 3;
/** ...and in the background after it, so later sittings read them from storage. */
const EXTRA_TOPUP = 6;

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
 * `{ items: { [phraseRef]: item }, pending }` for every card of a lesson.
 * Cards without a generated item still get a rule question (it needs no
 * model), so a lesson is always quizzable.
 */
export async function lessonItems(ruleKey) {
  const rule = getRuleByKey(ruleKey);
  if (rule?.quiz?.quizzes === false) return { items: {}, pending: false, missing: 0 };
  const [docs, pool] = await Promise.all([
    QuizItem.find({ ruleKey, ...USABLE_ITEM_FILTER }).lean(),
    fetchRulePool(ruleKey),
  ]);
  const byRef = new Map(docs.map((d) => [d.phraseRef, d]));
  const asksRule = Boolean(rule?.quiz?.ruleDimension);
  const items = {};
  let missing = 0;
  for (const card of pool) {
    const doc = byRef.get(card.phraseRef);
    if (doc) {
      const item = { ...toClientItem(doc), pool: card.pool };
      if (!asksRule) item.questions = { ...item.questions, rule: null };
      items[card.phraseRef] = item;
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
    items[card.phraseRef] = toClientItem({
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
    });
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

/** Items not used in recent sittings first, each part shuffled. */
function freshFirstOf(list, recent) {
  return [
    ...shuffle(list.filter((i) => !recent.has(i.id))),
    ...shuffle(list.filter((i) => recent.has(i.id))),
  ];
}

/**
 * Items dealt round-robin across lessons (one from each lesson, then the
 * second from each, ...) so a lesson with many items can't crowd out the
 * rest. Within a lesson, recently used items go last; `reserveFirst` puts
 * reserve-pool words ahead of lesson words.
 */
export function spreadByLesson(list, recent, { reserveFirst = false } = {}) {
  const groups = new Map();
  for (const item of list) {
    if (!groups.has(item.ruleKey)) groups.set(item.ruleKey, []);
    groups.get(item.ruleKey).push(item);
  }
  const queues = shuffle([...groups.values()]).map((group) => {
    const ordered = freshFirstOf(group, recent);
    if (!reserveFirst) return ordered;
    return [
      ...ordered.filter((i) => i.pool === 'reserve'),
      ...ordered.filter((i) => i.pool !== 'reserve'),
    ];
  });
  const out = [];
  for (let i = 0; queues.some((q) => i < q.length); i += 1) {
    for (const q of queues) if (i < q.length) out.push(q[i]);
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
 * The practice sitting: about three weak items and seven fresh words
 * (cross-pollinated first, then new roots from finished lessons' reserves).
 * Short supply in one bucket is filled from review, then the other bucket.
 */
export async function buildPractice({
  completedRules,
  knownRoots,
  knownLemmas = [],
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
  const lemmas = new Set(knownLemmas);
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
  const usedLemmas = new Set();
  // Rootless words (names like Musa) recur in several cases: one per sitting.
  const wordKey = (i) => i.root ?? `word:${normalizeArabic(i.arabic)}`;
  const perLesson = {};
  const lessonCap = Math.max(2, Math.ceil(PRACTICE_LENGTH / done.length));
  const out = [];
  // Cross-pollinated words ('practice') belong to no single lesson.
  const lessonOf = (i) => (i.ruleKey && i.ruleKey !== 'practice' ? i.ruleKey : null);
  const take = (q) => {
    used.add(q.item.phraseRef);
    usedRoots.add(wordKey(q.item));
    const lemma = lemmaOf(q.item);
    if (lemma) usedLemmas.add(lemma);
    const lesson = lessonOf(q.item);
    if (lesson) perLesson[lesson] = (perLesson[lesson] ?? 0) + 1;
    out.push(q);
  };
  const available = (i, { capped = true } = {}) => {
    if (used.has(i.phraseRef) || usedRoots.has(wordKey(i))) return false;
    const lemma = lemmaOf(i);
    if (lemma && usedLemmas.has(lemma)) return false;
    const lesson = lessonOf(i);
    return !capped || !lesson || (perLesson[lesson] ?? 0) < lessonCap;
  };
  const freshFirst = (list) => freshFirstOf(list, recent);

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
      spreadByLesson(reviewable, recent).map((i) => question('weak', 'rule', i, { dimension }))
    ),
  ];
  let weakTaken = 0;
  for (let round = 0; weakTaken < PRACTICE_MIX.weak && round < 20; round += 1) {
    let progressed = false;
    for (const queue of weakQueues) {
      if (weakTaken >= PRACTICE_MIX.weak) break;
      while (queue.length > 0) {
        const q = queue.shift();
        // A weak root or word form is tied to its lesson, so it ignores the cap.
        if (!available(q.item, { capped: q.type === 'rule' })) continue;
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
    for (const item of cross ?? []) {
      if (!lemmas.has(lemmaOf(item))) fresh.push(question('cross', 'structureMeaning', item));
    }
  } catch (err) {
    console.warn(`[quiz] cross-pollination: ${err?.message ?? err}`);
  }
  // A new word is a lemma the vocab doesn't hold yet (it collects by lemma).
  const seenTexts = new Set(
    items.filter((i) => seen.has(i.phraseRef)).map((i) => normalizeArabic(i.arabic))
  );
  const isNewWord = (i) =>
    !seen.has(i.phraseRef) &&
    !lemmas.has(lemmaOf(i)) &&
    !seenTexts.has(normalizeArabic(i.arabic));
  const newRootItems = spreadByLesson(
    items.filter((i) => i.root && !known.has(i.root) && isNewWord(i)),
    recent,
    { reserveFirst: true }
  );
  // Then new lemmas of roots the learner already knows.
  const newLemmaItems = spreadByLesson(
    items.filter((i) => !(i.root && !known.has(i.root)) && isNewWord(i)),
    recent,
    { reserveFirst: true }
  );
  for (const item of [...newRootItems, ...newLemmaItems]) {
    if (fresh.length >= PRACTICE_LENGTH * 2) break;
    const q = newWordQuestion(item, dimensions);
    if (q) fresh.push(q);
  }

  // Reserves used up: more words from the same lesson queries, past the cap.
  let extra = { items: [], generated: 0 };
  const need = PRACTICE_MIX.fresh + 2 - fresh.length;
  if (need > 0) {
    try {
      extra =
        (await withTimeout(
          extraLessonItems({ quizzed, items, known, lemmas, seen, recent, need }),
          CROSS_TIMEOUT_MS
        )) ?? extra;
    } catch (err) {
      console.warn(`[quiz] lesson extras: ${err?.message ?? err}`);
    }
    for (const item of extra.items) {
      const q = newWordQuestion(item, dimensions);
      if (q) fresh.push(q);
    }
  }

  // Spread new words across lessons first, then let any lesson top them up:
  // unlearned roots are often concentrated in a lesson or two.
  let freshTaken = 0;
  for (const capped of [true, false]) {
    for (const q of fresh) {
      if (freshTaken >= PRACTICE_MIX.fresh) break;
      if (!available(q.item, { capped })) continue;
      take(q);
      freshTaken += 1;
    }
  }

  // Anything reviewable to reach the full length.
  const types = ['rootMeaning', 'structureMeaning', 'rule'];
  const reviewPick = (list, kind, limit, { capped = true } = {}) => {
    let n = 0;
    for (const item of list) {
      if (n >= limit || out.length >= PRACTICE_LENGTH) break;
      if (!available(item, { capped })) continue;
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
  const reviewOrder = spreadByLesson(reviewable, recent);
  reviewPick(reviewOrder, 'review', PRACTICE_LENGTH);
  for (const q of fresh) {
    if (out.length >= PRACTICE_LENGTH) break;
    if (available(q.item)) take(q);
  }
  // Too few lessons to fill the sitting under the cap: fill without it.
  reviewPick(reviewOrder, 'review', PRACTICE_LENGTH, { capped: false });
  for (const q of fresh) {
    if (out.length >= PRACTICE_LENGTH) break;
    if (available(q.item, { capped: false })) take(q);
  }

  console.log(
    `[quiz] practice: ${out.length} questions (${weakTaken} weak, ${freshTaken} new of ${fresh.length} candidates, extra ${extra.items.length} generated ${extra.generated}) from ${Object.keys(perLesson).length} of ${done.length} lessons`
  );
  return { questions: shuffleKeepingFreshSpread(out) };
}

const extraInFlight = new Set();
const extraFailed = new Set();

/**
 * Generate quiz items for lesson cards past the root cap, with the lesson's
 * own generator context. Resolves to the stored docs that succeeded.
 */
async function generateExtras(cards, rootsByLesson) {
  const docs = await Promise.all(
    cards.map(async (card) => {
      extraInFlight.add(card.phraseRef);
      try {
        const [resolved] = await resolveCards([card]);
        if (!resolved) return null;
        const pool = [...(rootsByLesson.get(card.ruleKey) ?? [])].map((root) => ({ root }));
        const doc = await generateItem(resolved, {
          ...lessonContext(card.ruleKey, pool),
          pool: 'extra',
        });
        if (!doc) extraFailed.add(card.phraseRef);
        return doc;
      } catch (err) {
        extraFailed.add(card.phraseRef);
        console.warn(`[quiz] extra ${card.ruleKey} ${card.phraseRef}: ${err?.message ?? err}`);
        return null;
      } finally {
        extraInFlight.delete(card.phraseRef);
      }
    })
  );
  return docs.filter(Boolean);
}

/**
 * New words from finished lessons' queries past the root cap: unseen, lemma
 * not in the vocab, one per lemma and root, unknown roots first, spread
 * across lessons. Already-generated ones are in `items` (pool 'extra'), so
 * this only generates: up to EXTRA_GENERATE_MAX now, EXTRA_TOPUP more after.
 * Resolves to `{ items, generated }`.
 */
async function extraLessonItems({ quizzed, items, known, lemmas, seen, recent, need }) {
  if (!process.env.OPENAI_API_KEY) return { items: [], generated: 0 };
  const stored = new Set(items.map((i) => i.phraseRef));
  const rootsByLesson = new Map();
  for (const i of items) {
    if (!i.root) continue;
    if (!rootsByLesson.has(i.ruleKey)) rootsByLesson.set(i.ruleKey, new Set());
    rootsByLesson.get(i.ruleKey).add(i.root);
  }
  const lists = await Promise.all(quizzed.map((key) => fetchRuleExtras(key).catch(() => [])));
  const candidates = [];
  quizzed.forEach((ruleKey, n) => {
    for (const card of lists[n]) {
      if (!rootsByLesson.has(ruleKey)) rootsByLesson.set(ruleKey, new Set());
      rootsByLesson.get(ruleKey).add(card.root);
      if (stored.has(card.phraseRef) || seen.has(card.phraseRef)) continue;
      if (lemmas.has(card.lemma) || extraInFlight.has(card.phraseRef)) continue;
      if (extraFailed.has(card.phraseRef)) continue;
      candidates.push({ ...card, ruleKey, id: card.phraseRef });
    }
  });
  const usedItemLemmas = new Set(items.map(lemmaOf).filter(Boolean));
  const spread = spreadByLesson(candidates, recent);
  const ordered = [
    ...spread.filter((c) => !known.has(c.root)),
    ...spread.filter((c) => known.has(c.root)),
  ];
  const picked = [];
  const pickedKeys = new Set();
  for (const card of ordered) {
    if (picked.length >= need + EXTRA_TOPUP) break;
    // Lemmas that already have a stored item get served from storage instead.
    if (usedItemLemmas.has(card.lemma)) continue;
    if (pickedKeys.has(card.lemma) || pickedKeys.has(card.root)) continue;
    pickedKeys.add(card.lemma);
    pickedKeys.add(card.root);
    picked.push(card);
  }
  if (picked.length === 0) return { items: [], generated: 0 };

  const rejected = await QuizItem.find({
    phraseRef: { $in: picked.map((c) => c.phraseRef) },
    status: 'rejected',
  })
    .select('phraseRef')
    .lean();
  const skip = new Set(rejected.map((d) => d.phraseRef));
  const queue = picked.filter((c) => !skip.has(c.phraseRef));
  const now = queue.slice(0, Math.min(need, EXTRA_GENERATE_MAX));
  const later = queue.slice(now.length);
  if (later.length > 0) {
    generateExtras(later, rootsByLesson).then((docs) => {
      if (docs.length > 0) console.log(`[quiz] lesson extras: ${docs.length} more ready`);
    });
  }
  const docs = await generateExtras(now, rootsByLesson);
  return {
    items: docs.filter(isCurrentItem).map((doc) => forPractice(toClientItem(doc))),
    generated: docs.length,
  };
}

/** The lemma of an item's rooted word (what the vocab collects it by). */
function lemmaOf(item) {
  const words = item?.words ?? [];
  return (words.find((w) => w.root) ?? words[0])?.lemma ?? null;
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
