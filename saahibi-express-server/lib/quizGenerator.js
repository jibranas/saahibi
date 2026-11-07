import OpenAI from 'openai';

import { RULE_DIMENSIONS } from '../data/curriculum/quizConfig.js';
import { GENERATOR_VERSION, isCurrentItem, QuizItem } from '../models/QuizItem.js';
import { fetchRulePool } from './quizCorpus.js';
import {
  definitenessHint,
  definitenessOf,
  describeGrammar,
  ruleValue,
  wordFeatures,
} from './quizGrammar.js';
import { fetchRootMeaningByCompactRoot } from './rootMeanings.js';
import { getRuleByKey } from './ruleCatalog.js';

/**
 * Builds a card's three questions and caches them as a `QuizItem`.
 *
 * The two meaning questions come from one model call: the correct
 * translation, three root-swapped options (same structure) and three
 * structure-swapped options (same root). The roots to swap in are chosen here
 * so they are real roots the learner can later meet. The rule question is
 * read from morphology.
 */

export const QUIZ_MODEL = process.env.QUIZ_MODEL || 'gpt-4o-mini';
const DISTRACTOR_ROOT_COUNT = 3;
const MAX_OPTION_WORDS = 6;
const GENERATE_CONCURRENCY = 4;

/** Common roots to fall back on when a lesson has too few of its own. */
const FREQUENT_ROOTS = [
  'كتب', 'قول', 'علم', 'رحم', 'خلق', 'ءمن', 'عمل', 'كفر', 'جعل', 'رءي',
  'سمع', 'هدي', 'نزل', 'ذكر', 'رزق', 'ملك', 'قوم', 'ءرض', 'سمو', 'نور',
  'كون', 'ءتي', 'عبد', 'يوم', 'نفس', 'حسب', 'شهد', 'صبر', 'غفر', 'دخل',
];

/** Meanings to swap in for particle cards, which have no root. */
const PARTICLE_MEANINGS = [
  'In', 'From', 'On', 'Upon', 'With', 'Until', 'Towards', 'For', 'Like', 'About',
  'And', 'Then', 'Or', 'Not', 'Indeed', 'But', 'If', 'When',
];

let client = null;

function getClient() {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set');
  if (!client) client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}

const stringList = { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3 };

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    correct: { type: 'string' },
    rootGloss: { type: 'string' },
    rootDistractors: stringList,
    structureDistractors: stringList,
  },
  required: ['correct', 'rootGloss', 'rootDistractors', 'structureDistractors'],
};

const SYSTEM_PROMPT = `You write multiple-choice translation questions for learners of Quranic Arabic.
Each question shows an Arabic word or short phrase from the Quran and asks "What does this mean?".
You produce the correct short English translation and two kinds of wrong options.

The correct answer translates the Arabic exactly as shown, standing alone — its own form, not its role in the verse:
- The meaning itself comes from the word's root and the context gloss given for it — never from the examples in these instructions.
- Each word's "definiteness" line is authoritative. A noun with tanween and no ال is indefinite: كِتَابٌ is "A book", never "The book"; كُتُبٌ is "Books".
- A noun with ال is definite (الْكِتَابُ "The book"); a possessive pronoun gives كِتَابُهُ "His book", رَبُّنَا "Our Lord".
- Do not add words that are not in the Arabic — no "is", "are", "and", "of", "for", "in" — unless the word itself carries that particle as a prefix (وَ and, بِ with/by, لِ for, فَ so, كَ like).
- The "context gloss" comes from a verse translation and may include words implied by the verse (often in parentheses). Use it only as a hint for the core meaning.

Rules for every option:
- Short: at most ${MAX_OPTION_WORDS} words. Natural English. Capitalise the first letter. No trailing period. No Arabic, no transliteration, no parentheses.
- All seven strings must be distinct and plausible on their own.
- No wrong option may mean the same as the correct answer in English. "Most appreciative", "An appreciative one" and "A most appreciative one" are all the same — adding or dropping "a", "one", "most" or "very" changes nothing. Change number, person, definiteness or possession instead.
- Match the register of the correct answer (if it is "The book", options are noun phrases; if it is "He wrote", they are clauses).

rootDistractors (3): keep EXACTLY the same grammatical structure as the correct answer but swap the core meaning for the given alternatives, one per option, in the order given. A learner who understands the structure but not the vocabulary should be tempted.

structureDistractors (3): keep the SAME core meaning but change the grammar — definiteness (the/a), number (one/two/many), gender, person (I/you/he/they), tense, possessive (my/your/his/their), or an attached preposition (in/for/with). Prefer the changes the lesson teaches. A learner who knows the word but not the structure should be tempted.

rootGloss: the core meaning of the main root in 1 to 4 words, lowercase (e.g. "writing", "mercy, compassion"). For a particle, its core meaning.`;

function cleanOption(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[.。]+$/, '')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
}

function wordCount(text) {
  return text.split(/\s+/).filter(Boolean).length;
}

function glossWords(gloss) {
  return new Set(
    String(gloss ?? '')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 3)
  );
}

/**
 * Whether the card's own form rules out "the": its main noun has tanween and
 * no word in the phrase is made definite by ال or a possessive.
 */
export function isIndefiniteCard(card) {
  const words = card?.words ?? [];
  const main = words.find((w) => w.root) ?? words[0];
  if (definitenessOf(main) !== 'indefinite') return false;
  return !words.some((w) => ['definite', 'possessive'].includes(definitenessOf(w)));
}

/**
 * Two options with the same key read as the same English meaning:
 * "A most appreciative one", "Most appreciative" and "An appreciative one"
 * (the lessons never teach intensive forms). "The" (definiteness) and
 * "ones" (plural) still count as differences.
 */
export function sameMeaningKey(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(a|an)\s+/, '')
    .replace(/^(most|very)\s+/, '')
    .replace(/\s+(one|person|thing)$/, '')
    .trim();
}

/**
 * The first content problem with a set of options, or null. Shared by
 * generation and by re-checking stored items.
 */
// Example words in SYSTEM_PROMPT, with the root each one belongs to.
const PROMPT_EXAMPLE_ROOTS = { witness: 'شهد', book: 'كتب' };

function copiesPromptExample(correct, card) {
  return Object.entries(PROMPT_EXAMPLE_ROOTS).some(
    ([word, root]) => new RegExp(`\\b${word}`, 'i').test(correct) && card?.root !== root
  );
}

function optionsProblem({ correct, wrong }, card) {
  const all = [correct, ...wrong];
  if (new Set(all.map((o) => o.toLowerCase())).size !== all.length) return 'duplicates';
  if (all.some((o) => /[()]/.test(o))) return 'parentheses';
  if (card && isIndefiniteCard(card) && /^the\s/i.test(correct)) {
    return 'definite-answer-for-tanween';
  }
  // "Witness" next to "A witness" would be a second right answer.
  const correctKey = sameMeaningKey(correct);
  if (wrong.some((o) => sameMeaningKey(o) === correctKey)) return 'same-meaning-distractor';
  if (card && copiesPromptExample(correct, card)) return 'copied-example';
  return null;
}

/** Why a stored item's meaning options fail today's checks, or null. */
export function storedItemProblem(doc, card) {
  const root = doc.questions?.rootMeaning;
  if (!root?.correct) return null;
  const wrong = [...(root.distractors ?? []), ...(doc.questions?.structureMeaning?.distractors ?? [])];
  return optionsProblem({ correct: root.correct, wrong }, card);
}

export function validateGeneration(output, { rootGlossHint, card } = {}) {
  const correct = cleanOption(output?.correct);
  const roots = (output?.rootDistractors ?? []).map(cleanOption);
  const structure = (output?.structureDistractors ?? []).map(cleanOption);
  const rootGloss = cleanOption(output?.rootGloss).toLowerCase() || null;

  if (!correct || roots.length !== 3 || structure.length !== 3) {
    return { ok: false, reason: 'shape' };
  }
  if ([correct, ...roots, ...structure].some((o) => !o || wordCount(o) > MAX_OPTION_WORDS)) {
    return { ok: false, reason: 'length' };
  }
  const problem = optionsProblem({ correct, wrong: [...roots, ...structure] }, card);
  if (problem === 'same-meaning-distractor') {
    const clash = [...roots, ...structure].find((o) => sameMeaningKey(o) === sameMeaningKey(correct));
    return { ok: false, reason: problem, detail: `"${clash}" means the same as "${correct}".` };
  }
  if (problem) return { ok: false, reason: problem };
  // Root distractors must not smuggle the correct meaning back in.
  const leak = glossWords(`${rootGloss ?? ''} ${rootGlossHint ?? ''}`);
  for (const option of roots) {
    for (const word of glossWords(option)) {
      if (leak.has(word)) return { ok: false, reason: 'root-leak' };
    }
  }
  return { ok: true, value: { correct, rootGloss, roots, structure } };
}

function buildUserPrompt({ card, lessonLine, alternatives }) {
  const wordLines = card.words
    .map(
      (w) =>
        `- ${w.text} — context gloss: "${w.gloss ?? '?'}"; root: ${w.root ?? 'none'}; lemma: ${w.lemma ?? '?'}; ${describeGrammar(w.grammar)}${definitenessHint(w) ? `; definiteness: ${definitenessHint(w)}` : ''}`
    )
    .join('\n');
  const altLines = alternatives
    .map((a, i) => `${i + 1}. ${a.label}${a.meanings ? ` — ${a.meanings.join(', ')}` : ''}`)
    .join('\n');

  return `${lessonLine}

Phrase to translate: ${card.arabic}
${card.particleGloss ? `Lesson gloss of this particle: ${card.particleGloss}\n` : ''}Words:
${wordLines}
Main root: ${card.root ?? 'none'}
In context (${card.surahId}:${card.ayahNo}): ${card.ayahText}
Verse translation: ${card.ayahTranslation ?? 'unavailable'}

Alternative meanings for rootDistractors, use in this order:
${altLines}

Return JSON only.`;
}

const MAX_ATTEMPTS = 3;

/** What to tell the model after an attempt failed a check. */
const RETRY_HINTS = {
  shape: 'Return exactly one correct answer, 3 rootDistractors and 3 structureDistractors.',
  length: `Keep every option to at most ${MAX_OPTION_WORDS} words.`,
  duplicates: 'All seven options must be different strings.',
  parentheses: 'Do not use parentheses in any option.',
  'definite-answer-for-tanween':
    'The word has tanween and no ال, so it is indefinite: the correct answer must not start with "The".',
  'same-meaning-distractor':
    'A wrong option meant the same as the correct answer (only "a/an", "one", "most" or "very" differed). Every structure distractor must change number, person, definiteness or possession.',
  'copied-example':
    "The correct answer copied an example word from the instructions. Translate this word's own root.",
  'root-leak': "A root distractor reused the target root's meaning. Use only the alternative meanings given.",
};

function retryNote(reason, detail) {
  return `Your previous answer was rejected: ${detail ? `${detail} ` : ''}${RETRY_HINTS[reason] ?? reason}`;
}

async function callModel(prompt, { retryReason, retryDetail } = {}) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: prompt },
  ];
  if (retryReason) messages.push({ role: 'user', content: retryNote(retryReason, retryDetail) });
  const completion = await getClient().chat.completions.create({
    model: QUIZ_MODEL,
    temperature: 0.4,
    messages,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'quiz_item', strict: true, schema: OUTPUT_SCHEMA },
    },
  });
  const content = completion.choices?.[0]?.message?.content;
  if (!content) throw new Error('Empty model response');
  return JSON.parse(content);
}

const rootMeaningCache = new Map();

/** Top glosses for a root, or null when the dictionary has no entry. */
export async function rootMeanings(root, { count = 3 } = {}) {
  if (!root) return null;
  if (rootMeaningCache.has(root)) return rootMeaningCache.get(root);
  let value = null;
  try {
    const payload = await fetchRootMeaningByCompactRoot(root);
    const glosses = (payload?.cloud ?? []).slice(0, count).map((c) => c.text);
    value = glosses.length > 0 ? { root, meanings: glosses } : null;
  } catch {
    value = null;
  }
  rootMeaningCache.set(root, value);
  return value;
}

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function firstLetter(root) {
  return [...String(root ?? '')][0] ?? '';
}

/**
 * Meanings to swap in for the root question: other roots from the same lesson
 * first, then frequent Quranic roots, with a different first letter so the
 * options don't echo the target. Particle cards swap in other particles.
 */
async function pickAlternatives(card, poolRoots) {
  if (!card.root) {
    const own = cleanOption(card.particleGloss ?? card.words[0]?.gloss).toLowerCase();
    return shuffle(PARTICLE_MEANINGS)
      .filter((m) => !own.includes(m.toLowerCase()))
      .slice(0, DISTRACTOR_ROOT_COUNT)
      .map((label) => ({ label, root: null }));
  }
  const chosen = [];
  const tried = new Set([card.root]);
  for (const root of [...shuffle(poolRoots.filter(Boolean)), ...shuffle(FREQUENT_ROOTS)]) {
    if (chosen.length >= DISTRACTOR_ROOT_COUNT) break;
    if (tried.has(root)) continue;
    tried.add(root);
    if (firstLetter(root) === firstLetter(card.root)) continue;
    const meaning = await rootMeanings(root);
    if (meaning) chosen.push({ label: root, root, meanings: meaning.meanings });
  }
  return chosen;
}

function hashString(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) | 0;
  return Math.abs(h);
}

/** The rule question for a card, or null when no word on it can answer. */
export function buildRuleQuestion(card, { dimension, target = 'rooted', options }) {
  const spec = RULE_DIMENSIONS[dimension];
  if (!spec) return null;
  const eligible = card.words
    .map((w) => ({ w, value: ruleValue(dimension, w.grammar, { particle: card.particle }) }))
    .filter((e) => e.value);
  if (eligible.length === 0) return null;

  let pick = null;
  if (target === 'first') pick = eligible.find((e) => e.w === card.words[0]);
  else if (target === 'last') pick = eligible.find((e) => e.w === card.words[card.words.length - 1]);
  else if (target === 'any') pick = eligible[hashString(card.phraseRef) % eligible.length];
  else pick = eligible.find((e) => e.w.root);
  pick ??= eligible[0];

  const choices = options?.length ? options : spec.options;
  if (!choices.includes(pick.value)) return null;
  const word = card.particle ? card.arabic : pick.w.text;
  return {
    dimension,
    prompt: spec.prompt.replace('{word}', word),
    wordNo: pick.w.wordNo,
    word,
    correct: pick.value,
    options: choices,
  };
}

/**
 * Generate one card's item. `context` is `{ ruleKey, source, pool,
 * relatedRules, lessonLine, rule: { dimension, target, options }, poolRoots }`.
 * Returns the saved document, or null when the model output failed checks.
 */
export async function generateItem(card, context) {
  const alternatives = await pickAlternatives(card, context.poolRoots ?? []);
  if (alternatives.length < DISTRACTOR_ROOT_COUNT) {
    console.warn(`[quiz] ${context.ruleKey} ${card.phraseRef}: not enough alternative roots`);
    return null;
  }
  const target = await rootMeanings(card.root);
  const prompt = buildUserPrompt({ card, lessonLine: context.lessonLine, alternatives });

  let result = null;
  let retryReason = null;
  let retryDetail = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS && !result; attempt += 1) {
    const checked = validateGeneration(await callModel(prompt, { retryReason, retryDetail }), {
      rootGlossHint: target?.meanings?.join(' '),
      card,
    });
    if (checked.ok) result = checked.value;
    else {
      retryReason = checked.reason;
      retryDetail = checked.detail ?? null;
      console.warn(`[quiz] ${context.ruleKey} ${card.phraseRef}: rejected (${checked.reason})`);
    }
  }
  if (!result) return null;

  const words = card.words.map((w) => ({
    wordNo: w.wordNo,
    text: w.text,
    gloss: w.gloss,
    lemma: w.lemma,
    root: w.root,
    partOfSpeech: w.partOfSpeech,
    features: wordFeatures(w.grammar),
  }));
  const rule = context.rule ? buildRuleQuestion(card, context.rule) : null;

  return QuizItem.findOneAndUpdate(
    { ruleKey: context.ruleKey, phraseRef: card.phraseRef },
    {
      $set: {
        source: context.source ?? 'lesson',
        pool: context.pool ?? card.pool ?? 'lesson',
        rootKey: card.rootKey ?? (card.root ? `root:${card.root}` : null),
        surahId: card.surahId,
        ayahNo: card.ayahNo,
        wordNos: card.wordNos,
        arabic: card.arabic,
        words,
        root: card.root,
        rootGloss: result.rootGloss ?? target?.meanings?.[0] ?? null,
        features: [...new Set(words.flatMap((w) => w.features))],
        relatedRules: context.relatedRules ?? [context.ruleKey],
        questions: {
          rootMeaning: {
            correct: result.correct,
            distractors: result.roots,
            distractorRoots: alternatives.map((a) => a.root).filter(Boolean),
          },
          structureMeaning: card.root
            ? { correct: result.correct, distractors: result.structure, distractorRoots: [] }
            : null,
          rule,
        },
        status: 'generated',
        model: QUIZ_MODEL,
        generatorVersion: GENERATOR_VERSION,
      },
    },
    { upsert: true, new: true }
  ).lean();
}

function lessonContext(ruleKey, pool) {
  const rule = getRuleByKey(ruleKey);
  if (!rule) throw new Error(`Unknown rule: ${ruleKey}`);
  return {
    ruleKey,
    source: 'lesson',
    relatedRules: [ruleKey],
    lessonLine: `Lesson: ${rule.title}\nWhat the lesson teaches: ${rule.rule}`,
    rule: {
      dimension: rule.quiz?.ruleDimension,
      target: rule.quiz?.ruleTarget,
      options: rule.quiz?.ruleOptions,
    },
    poolRoots: pool.map((p) => p.root),
  };
}

/**
 * Cover a lesson's cards (shown and reserve). Generates at most `maxGenerate`
 * missing items so a request-time call stays bounded.
 */
export async function ensureQuizItemsForRule(
  ruleKey,
  { maxGenerate = Infinity, baseUrl, onProgress } = {}
) {
  if (getRuleByKey(ruleKey)?.quiz?.quizzes === false) {
    return {
      ruleKey,
      poolSize: 0,
      lessonCards: 0,
      existing: 0,
      generated: 0,
      skipped: 0,
      remaining: 0,
      items: [],
    };
  }
  const pool = await fetchRulePool(ruleKey, { baseUrl });
  const context = lessonContext(ruleKey, pool);
  const existing = (await QuizItem.find({ ruleKey }).lean()).filter(
    (doc) => isCurrentItem(doc) || doc.status === 'rejected'
  );
  const byRef = new Map(existing.map((doc) => [doc.phraseRef, doc]));

  // Lesson cards first, so a bounded run covers what the learner sees.
  const missing = pool
    .filter((card) => !byRef.has(card.phraseRef))
    .sort((a, b) => (a.pool === b.pool ? 0 : a.pool === 'lesson' ? -1 : 1));

  let generated = 0;
  let skipped = 0;
  const queue = missing.slice(0, Number.isFinite(maxGenerate) ? maxGenerate : missing.length);
  const worker = async () => {
    while (queue.length > 0) {
      const card = queue.shift();
      try {
        const doc = await generateItem(card, { ...context, pool: card.pool });
        if (doc) {
          byRef.set(doc.phraseRef, doc);
          generated += 1;
        } else {
          skipped += 1;
        }
      } catch (err) {
        skipped += 1;
        console.warn(`[quiz] ${ruleKey} ${card.phraseRef}: ${err?.message ?? err}`);
      }
      onProgress?.({ generated, skipped, remaining: missing.length - generated - skipped });
    }
  };
  await Promise.all(Array.from({ length: GENERATE_CONCURRENCY }, worker));

  // The cap or hidden examples can move a card between shown and reserve.
  const poolByRef = new Map(pool.map((card) => [card.phraseRef, card.pool]));
  const moved = existing.filter(
    (doc) => poolByRef.has(doc.phraseRef) && poolByRef.get(doc.phraseRef) !== doc.pool
  );
  for (const doc of moved) {
    await QuizItem.updateOne({ _id: doc._id }, { $set: { pool: poolByRef.get(doc.phraseRef) } });
  }

  return {
    ruleKey,
    poolSize: pool.length,
    lessonCards: pool.filter((c) => c.pool === 'lesson').length,
    existing: existing.length,
    generated,
    skipped,
    remaining: Math.max(0, missing.length - generated - skipped),
    items: [...byRef.values()],
  };
}

/**
 * Re-check a lesson's stored items against today's checks, without calling
 * the model, and regenerate only the ones that fail.
 */
export async function revalidateRule(ruleKey, { baseUrl } = {}) {
  const pool = await fetchRulePool(ruleKey, { baseUrl });
  const cards = new Map(pool.map((card) => [card.phraseRef, card]));
  const docs = (
    await QuizItem.find({ ruleKey, source: 'lesson', status: { $ne: 'rejected' } }).lean()
  ).filter(isCurrentItem);
  const context = lessonContext(ruleKey, pool);

  const failures = [];
  for (const doc of docs) {
    const card = cards.get(doc.phraseRef);
    const reason = card && storedItemProblem(doc, card);
    if (reason) failures.push({ doc, card, reason });
  }

  let fixed = 0;
  let hidden = 0;
  for (const { doc, card, reason } of failures) {
    console.log(`[quiz] ${ruleKey} ${doc.arabic} (${reason}): ${doc.questions.rootMeaning.correct}`);
    const next = await generateItem(card, { ...context, pool: card.pool });
    if (next && !storedItemProblem(next, card)) {
      fixed += 1;
    } else {
      await QuizItem.updateOne({ _id: doc._id }, { status: 'rejected' });
      hidden += 1;
    }
  }
  return { ruleKey, checked: docs.length, failed: failures.length, fixed, hidden };
}

/** Throw away a lesson item's questions and generate them again. */
export async function regenerateQuizItem(id) {
  const doc = await QuizItem.findById(id).lean();
  if (!doc || doc.source !== 'lesson') return null;
  const pool = await fetchRulePool(doc.ruleKey);
  const card = pool.find((p) => p.phraseRef === doc.phraseRef);
  if (!card) return null;
  return generateItem(card, { ...lessonContext(doc.ruleKey, pool), pool: card.pool });
}
