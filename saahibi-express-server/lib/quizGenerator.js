import OpenAI from 'openai';

import { FEATURES, RULE_DIMENSIONS } from '../data/curriculum/quizConfig.js';
import { GENERATOR_VERSION, isCurrentItem, QuizItem } from '../models/QuizItem.js';
import { matchForm } from '../../saahibi-app/utils/formMatch.js';
import { ensurePhraseIndex, phraseForWord } from './phraseForms.js';
import { fetchRulePool, resolveCards } from './quizCorpus.js';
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
- When the root has several senses, use the most common one that fits the verse.
- Each word's "number" is authoritative too. A plural noun must be plural in English: بَيِّنَاتٌ is "Clear proofs", never "Clear"; مُؤْمِنُونَ is "Believers". A dual must say "two": فِئَتَيْنِ is "Two hosts".
- When a "Meaning shown to the learner" is given, the correct answer must use one of those words, changing only its grammar ("host" can become "Two hosts"; "to be abundant" can become "Abundant"). A plural or dual adjective used as a noun may add the noun it implies ("clear" can become "Clear proofs", "righteous" can become "Righteous ones"). Never paraphrase it ("A lot" for "abundant" is wrong). If several are shown, use the one that best fits the verse.
- A feminine singular adjective (كَثِيرَةٌ, number=singular) also describes non-human plurals in Arabic (مَغَانِمُ كَثِيرَةٌ "abundant spoils"), so a plural English option ("Abundant things") is not wrong for it. Change definiteness or possession instead. This only applies to singular words; a feminine plural (بَيِّنَاتٌ, number=plural) is a true plural.

Rules for every option:
- Short: at most ${MAX_OPTION_WORDS} words. Natural English. Capitalise the first letter. No trailing period. No Arabic, no transliteration, no parentheses.
- All seven strings must be distinct and plausible on their own.
- No wrong option may mean the same as the correct answer in English. "Most appreciative", "An appreciative one" and "A most appreciative one" are all the same — adding or dropping "a", "one", "most" or "very" changes nothing. Change number, person, definiteness or possession instead.
- Every listed sense of the main root is a correct translation. No wrong option may use one of those senses in the same grammatical form as the correct answer, and rootDistractors may not use them at all.
- Match the register of the correct answer (if it is "The book", options are noun phrases; if it is "He wrote", they are clauses).

rootDistractors (3): keep EXACTLY the same grammatical structure as the correct answer but swap the core meaning for the given alternatives, one per option, in the order given. A learner who understands the structure but not the vocabulary should be tempted.

structureDistractors (3): keep the SAME core meaning (the same English word as the correct answer, not a synonym) but change the grammar — definiteness (the/a), number (one/two/many), gender, person (I/you/he/they), tense, possessive (my/your/his/their), or an attached preposition (in/for/with). Prefer the changes the lesson teaches. A learner who knows the word but not the structure should be tempted.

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

// English words that carry grammar (number, person, definiteness, possession,
// prepositions), never a root's meaning.
const GRAMMAR_WORDS = new Set(
  `a an the of to in on at by for with from into upon and or but so not no
  one ones who whom whose which that this these those he him his she her hers
  it its they them their theirs we us our ours you your yours i me my mine
  two both all some many most very be is are was were will shall has have had
  do does did as like then if when until than there here own himself herself
  itself themselves yourself yourselves ourselves`.split(/\s+/)
);

/** "hosts" → "host", "armies" → "army", "boxes" → "box". */
export function stemWord(word) {
  const w = String(word ?? '').toLowerCase();
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(ss|x|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function englishWords(text) {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** Stems of the meaning-bearing words in some glosses or options. */
export function senseWords(texts) {
  const out = new Set();
  for (const text of texts) {
    for (const word of englishWords(text)) {
      if (word.length > 2 && !GRAMMAR_WORDS.has(word)) out.add(stemWord(word));
    }
  }
  return out;
}

/** The grammatical ending a blanked word still carries: "hosts" → "s". */
function inflection(word) {
  if (stemWord(word) !== word) return 's';
  for (const ending of ['ing', 'est', 'ed', 'er', 'ly']) {
    if (word.length > ending.length + 2 && word.endsWith(ending)) return ending;
  }
  return '';
}

/**
 * An option with the root's meaning blanked out, leaving its grammar:
 * "Two hosts" and "Two groups" both read "two _s", "A host" reads "a _".
 * A run of blanked words keeps only the last one's ending (the English head).
 */
export function optionSkeleton(text, senses) {
  const parts = [];
  for (const word of englishWords(text)) {
    if (!senses.has(stemWord(word))) {
      parts.push(word);
      continue;
    }
    const part = `_${inflection(word)}`;
    if (parts[parts.length - 1]?.startsWith('_')) parts[parts.length - 1] = part;
    else parts.push(part);
  }
  return parts.join(' ');
}

/**
 * A structure distractor that keeps the correct answer's grammar and only
 * swaps in another sense of the same root, so it is also a right answer.
 */
export function synonymSwap(correct, option, senses) {
  const shape = optionSkeleton(correct, senses);
  if (!shape.includes('_') || optionSkeleton(option, senses) !== shape) return false;
  return sameMeaningKey(option) !== sameMeaningKey(correct);
}

function mainWord(card) {
  const words = card?.words ?? [];
  return words.find((w) => w.root && w.root === card.root) ?? words.find((w) => w.root) ?? null;
}

// A verb's tense is spelled in the English word itself ("wrote", "writes"),
// so blanking root words would hide real structure changes.
function isVerbCard(card) {
  const word = mainWord(card);
  return (word?.grammar?.partOfSpeech ?? word?.partOfSpeech) === 'V';
}

/** The first synonym problem with a set of options, or null. */
function senseProblem({ correct, roots, structure }, card, rootSenses) {
  if (!rootSenses || rootSenses.size === 0) return null;
  const own = senseWords([correct]);
  const senses = new Set([...rootSenses, ...own]);
  // Words the correct answer already has are the shared frame ("A barren
  // woman" / "A painful woman"), not a leak.
  for (const option of roots) {
    const leaked = englishWords(option).find(
      (w) => !GRAMMAR_WORDS.has(w) && !own.has(stemWord(w)) && rootSenses.has(stemWord(w))
    );
    if (leaked) {
      return { reason: 'root-leak', detail: `"${option}" uses "${leaked}", a meaning of this root.` };
    }
  }
  if (isVerbCard(card)) return null;
  const clash = structure.find((option) => synonymSwap(correct, option, senses));
  if (clash) {
    return {
      reason: 'synonym-distractor',
      detail: `"${clash}" only swaps in another sense of this root, so it also translates the word.`,
    };
  }
  return null;
}

const FILLER_WORDS = new Set(['a', 'an', 'the', 'to', 'of', 'and', 'or', 'be']);

function contentWords(text) {
  const words = englishWords(text);
  const content = words.filter((w) => w.length > 2 && !GRAMMAR_WORDS.has(w));
  return content.length > 0 ? content : words.filter((w) => !FILLER_WORDS.has(w));
}

const IRREGULAR_PLURALS = { men: 'man', women: 'woman', people: 'person', children: 'child' };

// English spells gender with another word; changing it is a structure change.
const GENDER_BASE = {
  woman: 'man',
  female: 'male',
  daughter: 'son',
  sister: 'brother',
  mother: 'father',
  queen: 'king',
  girl: 'boy',
};

// So is changing a number spelled as a numeral ("One" → "Two").
const NUMBER_WORDS = new Set(
  'one two three four five six seven eight nine ten eleven twelve first second third'.split(' ')
);

function headStem(word) {
  const base = IRREGULAR_PLURALS[word] ?? stemWord(word);
  if (NUMBER_WORDS.has(base)) return '#';
  // "easier", "easiest", "easily" → "easy"
  const plain = base.replace(/i(er|est|ly)$/, 'y');
  return GENDER_BASE[plain] ?? plain;
}

// "abundance" / "abundant", "merciful" / "mercy", "seer" / "see",
// "outstretched" / "stretched": one word with another ending.
function sameHeadword(a, b) {
  const x = headStem(a);
  const y = headStem(b);
  if (x === y) return true;
  const shorter = x.length <= y.length ? x : y;
  const longer = shorter === x ? y : x;
  if (shorter.length >= 5 && longer.includes(shorter)) return true;
  let common = 0;
  while (common < shorter.length && x[common] === y[common]) common += 1;
  if (common === shorter.length) return shorter.length >= 4 || longer.length - shorter.length <= 2;
  return common >= 5 || (common >= 4 && common >= 0.8 * shorter.length);
}

/**
 * Structure distractors keep the correct answer's own word and change only
 * its grammar: "Abundant" → "Their abundance", never "Many" or "A lot",
 * which would be right answers too. Verbs are exempt ("wrote" / "writes").
 */
function structureDriftProblem(correct, structure, card) {
  if (!card?.root || isVerbCard(card)) return null;
  const own = contentWords(correct);
  const drift = structure.find(
    (option) => !englishWords(option).some((w) => own.some((o) => sameHeadword(w, o)))
  );
  if (!drift) return null;
  return {
    reason: 'structure-drift',
    detail: `"${drift}" does not use the word "${own.join(' ')}" from the correct answer.`,
  };
}

/**
 * The correct answer must use a meaning the card shows ("Abundant", not "A
 * lot"). Verbs are exempt: "wrote" can't be matched to "to write". So are
 * nouns whose matched dictionary form only has verb glosses ("to gather" for
 * أَجْمَعِينَ): the form is a poor fit and the card's wording can't be used.
 */
function offCardProblem(correct, shown, card) {
  if (!shown?.length || isVerbCard(card)) return null;
  if (shown.every((m) => /^(\d+\s*)?to\s/i.test(m.trim()))) return null;
  const allowed = shown.flatMap(contentWords);
  if (allowed.length === 0) return null;
  const used = contentWords(correct);
  if (used.some((w) => allowed.some((a) => sameHeadword(w, a)))) return null;
  return {
    reason: 'off-card-meaning',
    detail: `"${correct}" does not use the meaning shown on the card (${shown.slice(0, PROMPT_SENSE_COUNT).join('; ')}).`,
  };
}

const DUAL_WORDS = new Set(['two', 'both', 'pair', 'twin', 'twins', 'twice', 'double']);
const PLURAL_WORDS = new Set([
  ...DUAL_WORDS,
  'many', 'ones', 'all', 'several', 'few', 'three', 'four', 'five', 'six', 'seven',
  'eight', 'nine', 'ten', 'people', 'mankind', 'humankind', 'folk', 'kin', 'cattle',
  'livestock', 'offspring', 'progeny',
]);

/** Whether an English option reads as more than one: "Clear proofs", "Two hosts", "Men". */
export function readsPlural(text) {
  return englishWords(text).some(
    (w) =>
      PLURAL_WORDS.has(w) ||
      IRREGULAR_PLURALS[w] ||
      (!GRAMMAR_WORDS.has(w) && w.length > 3 && /[^su]s$/.test(w) && stemWord(w) !== w)
  );
}

/**
 * A plural or dual noun needs a plural or "two" answer: بَيِّنَاتٌ is "Clear
 * proofs", not "Clear". "The righteous" stays allowed: English reads a bare
 * adjective after "the" as plural. Singular words are not checked, since a
 * feminine singular adjective can describe a plural.
 */
function numberProblem(correct, card) {
  const grammar = mainWord(card)?.grammar;
  if (grammar?.partOfSpeech !== 'N') return null;
  if (grammar.number === 2) {
    if (englishWords(correct).some((w) => DUAL_WORDS.has(w))) return null;
    return {
      reason: 'number-mismatch',
      detail: `"${correct}" is not dual, but the Arabic word is dual.`,
    };
  }
  if (grammar.number !== 3) return null;
  if (readsPlural(correct) || /^the\s+[a-z]+$/i.test(correct)) return null;
  return {
    reason: 'number-mismatch',
    detail: `"${correct}" is singular, but the Arabic word is plural.`,
  };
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
 * "ones" (plural) still count as differences, but "Dumb people" is "Dumb ones".
 */
export function sameMeaningKey(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(a|an)\s+/, '')
    .replace(/^(most|very)\s+/, '')
    .replace(/\s+(one|person|thing)$/, '')
    .replace(/\s+(people|persons|things)$/, ' ones')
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
export function storedItemProblem(doc, card, senses, shown) {
  return storedItemCheck(doc, card, senses, shown)?.reason ?? null;
}

/** Like `storedItemProblem`, with a `detail` line for meaning problems. */
export function storedItemCheck(doc, card, senses, shown) {
  const root = doc.questions?.rootMeaning;
  if (!root?.correct) return null;
  const roots = root.distractors ?? [];
  const structure = doc.questions?.structureMeaning?.distractors ?? [];
  const problem = optionsProblem({ correct: root.correct, wrong: [...roots, ...structure] }, card);
  if (problem) return { reason: problem };
  return (
    numberProblem(root.correct, card ?? doc) ??
    offCardProblem(root.correct, shown, card ?? doc) ??
    senseProblem({ correct: root.correct, roots, structure }, card ?? doc, senses) ??
    structureDriftProblem(root.correct, structure, card ?? doc)
  );
}

export function validateGeneration(output, { rootGlossHint, card, senses, shown } = {}) {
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
  const sense =
    numberProblem(correct, card) ??
    offCardProblem(correct, shown, card) ??
    senseProblem({ correct, roots, structure }, card, senses) ??
    structureDriftProblem(correct, structure, card);
  if (sense) return { ok: false, ...sense };
  return { ok: true, value: { correct, rootGloss, roots, structure } };
}

const PROMPT_SENSE_COUNT = 12;

function buildUserPrompt({ card, lessonLine, alternatives, rootSenses, shown }) {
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
${shown?.length ? `Meaning shown to the learner: ${shown.slice(0, PROMPT_SENSE_COUNT).join('; ')}\n` : ''}${rootSenses?.length ? `Senses of the main root (all count as correct): ${rootSenses.slice(0, PROMPT_SENSE_COUNT).join(', ')}\n` : ''}In context (${card.surahId}:${card.ayahNo}): ${card.ayahText}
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
  'synonym-distractor':
    'Another sense of this same root is also a correct translation. Structure distractors must change grammar, not swap in a synonym.',
  'structure-drift':
    'Every structureDistractor must reuse the English word of the correct answer and change only its grammar (number, definiteness, possession, person). No synonyms or other words.',
  'off-card-meaning':
    'The correct answer must use one of the meanings shown to the learner, changing only its grammar. Do not paraphrase it.',
  'number-mismatch':
    'Match the Arabic word\'s number: a plural word needs a plural English answer ("Clear proofs", "Believers"), a dual needs "two". Make the structure distractors the singular or other forms instead.',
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

const MAX_SENSE_GLOSS_WORDS = 2;

// A root's dictionary payload (`cloud` and `forms`), or null.
const rootPayloadCache = new Map();

function rootPayload(root) {
  if (!rootPayloadCache.has(root)) {
    rootPayloadCache.set(
      root,
      fetchRootMeaningByCompactRoot(root).catch(() => null)
    );
  }
  return rootPayloadCache.get(root);
}

/** Every gloss of a root, most frequent first; [] when the dictionary has none. */
async function allRootGlosses(root) {
  const payload = await rootPayload(root);
  return (payload?.cloud ?? []).map((c) => c.text).filter(Boolean);
}

/**
 * The meanings the card shows for its word: the dictionary form the app's
 * `matchForm` links it to, looked up the way `/api/word-grammar` feeds the
 * card (a dictionary phrase and its root win). Like the card, falls back to
 * the word's verse gloss when the form has no meanings. [] for multi-word
 * cards and particles.
 */
export async function cardMeanings(card) {
  if (!card?.root || card.particle || card.words?.length !== 1) return [];
  const word = card.words[0];
  await ensurePhraseIndex();
  const phrase = phraseForWord(card.surahId, card.ayahNo, word.wordNo);
  const root = phrase?.root ?? word.grammar?.root ?? word.root;
  const form = root
    ? matchForm({ text: word.text, grammar: { ...word.grammar, phrase } }, await rootPayload(root))
    : null;
  const meanings = (form?.meanings ?? []).filter(Boolean);
  if (meanings.length > 0) return meanings;
  const gloss = String(word.gloss ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return gloss ? [gloss] : [];
}

/** Top glosses for a root, or null when the dictionary has no entry. */
export async function rootMeanings(root, { count = 3 } = {}) {
  if (!root) return null;
  const glosses = (await allRootGlosses(root)).slice(0, count);
  return glosses.length > 0 ? { root, meanings: glosses } : null;
}

/**
 * English words that translate the card's main root: its most frequent
 * dictionary glosses (the ones the prompt lists; rarer ones are idiom noise
 * like "god" or "thing") plus the verse gloss of each word built on it.
 */
export async function rootSenseWords(card, shown = []) {
  if (!card?.root) return new Set();
  const glosses = translationGlosses((await allRootGlosses(card.root)).slice(0, PROMPT_SENSE_COUNT));
  const wordGlosses = (card.words ?? []).filter((w) => w.root === card.root).map((w) => w.gloss);
  return senseWords([...glosses, ...translationGlosses(shown), ...wordGlosses]);
}

/**
 * Glosses that translate rather than explain. Longer ones explain ("to
 * disobey or ignore a command of God"), capitalised ones describe ("an
 * attribute of God"), "not to believe" means the opposite of its words, and
 * "particularly by God" is the tail of a gloss split at a comma.
 */
export function translationGlosses(glosses) {
  return glosses.filter(
    (g) =>
      !/[A-Z]/.test(g) &&
      !/\b(not|no|never|without)\b/i.test(g) &&
      !/^(particularly|especially|or|and|as|by|i\.e|e\.g)\b/i.test(g.trim()) &&
      senseWords([g]).size <= MAX_SENSE_GLOSS_WORDS
  );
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
  const shown = await cardMeanings(card);
  const senses = await rootSenseWords(card, shown);
  const prompt = buildUserPrompt({
    card,
    lessonLine: context.lessonLine,
    alternatives,
    rootSenses: card.root ? await allRootGlosses(card.root) : [],
    shown,
  });

  let result = null;
  let retryReason = null;
  let retryDetail = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS && !result; attempt += 1) {
    const checked = validateGeneration(await callModel(prompt, { retryReason, retryDetail }), {
      rootGlossHint: target?.meanings?.join(' '),
      card,
      senses,
      shown,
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

export function lessonContext(ruleKey, pool) {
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
 * the model, and regenerate only the ones that fail (or just report them
 * with `dryRun`).
 */
export async function revalidateRule(ruleKey, { baseUrl, dryRun = false, skip } = {}) {
  const pool = await fetchRulePool(ruleKey, { baseUrl });
  const cards = new Map(pool.map((card) => [card.phraseRef, card]));
  const docs = (
    await QuizItem.find({ ruleKey, source: 'lesson', status: { $ne: 'rejected' } }).lean()
  ).filter(isCurrentItem);
  const context = lessonContext(ruleKey, pool);

  // Items whose card has left the lesson's pool (reserve swaps, extras) are
  // still served in practice.
  const orphans = docs.filter((doc) => !cards.has(doc.phraseRef));
  for (const card of await cardsFromDocs(orphans)) cards.set(card.phraseRef, card);

  return revalidateDocs(ruleKey, docs, cards, () => context, { dryRun, skip });
}

/** Re-check practice-only items (cross-pollinated words) the same way. */
export async function revalidatePractice({ dryRun = false, skip } = {}) {
  const docs = (
    await QuizItem.find({ source: 'practice', status: { $ne: 'rejected' } }).lean()
  ).filter(isCurrentItem);
  const cards = new Map((await cardsFromDocs(docs)).map((card) => [card.phraseRef, card]));
  const contextFor = (doc) => ({
    ruleKey: 'practice',
    source: 'practice',
    relatedRules: doc.relatedRules,
    lessonLine:
      `Practice word the learner has never seen. It combines things learned in separate lessons: ${(doc.features ?? []).map((f) => FEATURES[f] ?? f).join(', ')}.\n` +
      'Structure distractors should change exactly those features (e.g. definite vs indefinite, plural vs singular vs dual).',
    rule: { dimension: doc.questions?.rule?.dimension ?? 'case', target: 'first' },
    poolRoots: [],
  });
  return revalidateDocs('practice', docs, cards, contextFor, { dryRun, skip });
}

/** Rebuild generator cards for stored rooted items from their word refs. */
function cardsFromDocs(docs) {
  return resolveCards(
    docs
      .filter((doc) => doc.root && doc.wordNos?.length)
      .map((doc) => ({
        phraseRef: doc.phraseRef,
        rootKey: doc.rootKey,
        pool: doc.pool,
        surahId: doc.surahId,
        ayahNo: doc.ayahNo,
        refs: doc.wordNos.map((wordNo) => ({ surahId: doc.surahId, ayahNo: doc.ayahNo, wordNo })),
        particle: false,
      }))
  );
}

// `skip` holds phraseRefs to leave alone, e.g. a card whose own dictionary
// match is wrong, so regenerating toward its meaning would spread the error.
async function revalidateDocs(label, docs, cards, contextFor, { dryRun, skip }) {
  const failures = [];
  for (const doc of docs) {
    const card = cards.get(doc.phraseRef);
    if (!card || skip?.has(doc.phraseRef)) continue;
    const shown = await cardMeanings(card);
    const senses = await rootSenseWords(card, shown);
    const problem = storedItemCheck(doc, card, senses, shown);
    if (problem) failures.push({ doc, card, senses, shown, ...problem });
  }
  if (dryRun) return { ruleKey: label, checked: docs.length, failed: failures.length, fixed: 0, hidden: 0, failures };

  let fixed = 0;
  let hidden = 0;
  for (const { doc, card, reason, senses, shown } of failures) {
    console.log(`[quiz] ${label} ${doc.arabic} (${reason}): ${doc.questions.rootMeaning.correct}`);
    const next = await generateItem(card, { ...contextFor(doc), pool: card.pool });
    if (next && !storedItemProblem(next, card, senses, shown)) {
      fixed += 1;
    } else {
      await QuizItem.updateOne({ _id: doc._id }, { status: 'rejected' });
      hidden += 1;
    }
  }
  return { ruleKey: label, checked: docs.length, failed: failures.length, fixed, hidden };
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
