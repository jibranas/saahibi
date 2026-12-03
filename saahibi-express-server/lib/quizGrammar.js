import { RULE_DIMENSIONS } from '../data/curriculum/quizConfig.js';
import { surahSegments } from './morphologyStore.js';

/**
 * Word-level grammar read from the in-memory morphology store, plus the two
 * things the quiz derives from it: the answer to a rule question, and the
 * word's salient features (what a learner must know to decode it).
 *
 * The corpus only uses the coarse POS codes N / V / P, leaves NominalState
 * empty for ال-definite nouns (the DET prefix marks them), and stores an
 * unmarked singular as Number 0.
 */

function pickMainSegment(segments) {
  return (
    segments.find((s) => s.Root && String(s.Root).trim() !== '') ??
    segments.find((s) => s.NominalCase && String(s.NominalCase).trim() !== '') ??
    segments.find((s) => !s.PrefixType && !s.SuffixType) ??
    segments[segments.length - 1] ??
    null
  );
}

export function wordSegments(surahId, ayahNo, wordNo) {
  return surahSegments(surahId).filter(
    (s) => Number(s.AyahNo) === Number(ayahNo) && Number(s.WordNo) === Number(wordNo)
  );
}

export function grammarFromSegments(segments) {
  if (!segments || segments.length === 0) return null;
  const main = pickMainSegment(segments);
  const pos = String(main?.PartOfSpeech ?? '') || null;
  const root = String(main?.Root ?? '').replace(/\s/g, '').trim() || null;
  const hasDet = segments.some((s) => s.PrefixType === 'DET');
  const mainIndex = segments.indexOf(main);
  return {
    partOfSpeech: pos,
    root: root && pos !== 'P' ? root : null,
    lemma: main?.Lemma || null,
    gender: Number(main?.Gender) || 0,
    number: Number(main?.Number) || 0,
    person: Number(main?.Person) || 0,
    nominalCase: main?.NominalCase || null,
    nominalState: hasDet ? 'DEF' : main?.NominalState || null,
    nominalDerivation: main?.NominalDerivation || null,
    hasJarPrefix: segments.some((s, i) => i < mainIndex && s.PrefixType === 'P'),
    hasPronounSuffix: segments.some(
      (s, i) => i > mainIndex && s.SuffixType === 'PRON'
    ),
    prefixes: segments.map((s) => s.PrefixType).filter(Boolean),
    suffixes: segments.map((s) => s.SuffixType).filter(Boolean),
  };
}

export function grammarFor(surahId, ayahNo, wordNo) {
  return grammarFromSegments(wordSegments(surahId, ayahNo, wordNo));
}

const CASE_LABEL = { NOM: 'Marfu', ACC: 'Mansub', GEN: 'Majrur' };

/** The correct option for a rule question, or null when the word can't answer it. */
export function ruleValue(dimension, grammar, { particle = false } = {}) {
  if (particle) return dimension === 'pos' ? 'Harf' : null;
  if (!grammar) return null;
  const isNoun = grammar.partOfSpeech === 'N';
  switch (dimension) {
    case 'pos':
      if (grammar.partOfSpeech === 'V') return "Fi'l";
      if (isNoun) return 'Ism';
      if (grammar.partOfSpeech === 'P') return 'Harf';
      return null;
    case 'case':
      return CASE_LABEL[grammar.nominalCase] ?? null;
    case 'gender':
      if (!isNoun) return null;
      if (grammar.gender === 1) return 'Masculine';
      if (grammar.gender === 2) return 'Feminine';
      return null;
    case 'number':
      if (!isNoun) return null;
      if (grammar.number === 2) return 'Dual';
      if (grammar.number === 3) return 'Plural';
      return 'Singular';
    case 'definiteness': {
      const options = RULE_DIMENSIONS.definiteness.options;
      if (grammar.nominalState === 'DEF') return options[0];
      if (grammar.nominalState === 'INDEF') return options[1];
      return null;
    }
    default:
      return null;
  }
}

/** Features a learner must know to decode the word (see `FEATURES`). */
export function wordFeatures(grammar) {
  if (!grammar || grammar.partOfSpeech !== 'N') return [];
  const out = [];
  if (grammar.nominalCase) out.push('case');
  if (grammar.gender === 2) out.push('feminine');
  if (grammar.number === 2) out.push('dual');
  if (grammar.number === 3) out.push('plural');
  if (grammar.nominalState === 'DEF') out.push('definite');
  if (grammar.hasPronounSuffix) out.push('possessive');
  if (grammar.hasJarPrefix) out.push('jarPrefix');
  return out;
}

// Fathatan, dammatan, kasratan, plus the Uthmani "open" tanween marks.
const TANWEEN = /[\u064B-\u064D\u08F0-\u08F2]/;

export function hasTanween(text) {
  return TANWEEN.test(String(text ?? ''));
}

/**
 * How a noun's own form fixes "the" / "a" in English: ال or a possessive
 * makes it definite, tanween makes it indefinite. Null for non-nouns.
 */
export function definitenessOf(word) {
  const grammar = word?.grammar;
  if (!grammar || grammar.partOfSpeech !== 'N') return null;
  if (grammar.nominalState === 'DEF') return 'definite';
  if (grammar.hasPronounSuffix) return 'possessive';
  if (hasTanween(word.text)) return 'indefinite';
  return 'unmarked';
}

const DEFINITENESS_HINT = {
  definite: 'definite (has ال): use "the"',
  possessive: 'definite (possessive pronoun): use my/your/his/her/its/our/their',
  indefinite: 'INDEFINITE (tanween, no ال): use "a/an" or a bare plural, never "the"',
  unmarked:
    'no ال, no tanween: indefinite unless a following noun in this phrase owns it (idafa: "the X of ...")',
};

export function definitenessHint(word) {
  const state = definitenessOf(word);
  return state ? DEFINITENESS_HINT[state] : null;
}

const NUMBER_NAME = { 1: 'singular', 2: 'dual', 3: 'plural' };
const GENDER_NAME = { 1: 'masculine', 2: 'feminine' };

export function describeGrammar(grammar) {
  if (!grammar) return 'unknown';
  const parts = [];
  if (grammar.partOfSpeech) parts.push(`pos=${grammar.partOfSpeech}`);
  if (grammar.nominalCase) parts.push(`case=${grammar.nominalCase}`);
  if (grammar.nominalState) parts.push(`state=${grammar.nominalState}`);
  if (grammar.partOfSpeech === 'N' && grammar.number !== 2 && grammar.number !== 3) {
    parts.push('number=singular');
  } else if (grammar.number) {
    parts.push(`number=${NUMBER_NAME[grammar.number] ?? grammar.number}`);
  }
  if (grammar.gender) parts.push(`gender=${GENDER_NAME[grammar.gender] ?? grammar.gender}`);
  if (grammar.person) parts.push(`person=${grammar.person}`);
  if (grammar.nominalDerivation) parts.push(`derivation=${grammar.nominalDerivation}`);
  if (grammar.prefixes?.length) parts.push(`prefixes=${grammar.prefixes.join('+')}`);
  if (grammar.suffixes?.length) parts.push(`suffixes=${grammar.suffixes.join('+')}`);
  return parts.join(' ') || 'unknown';
}
