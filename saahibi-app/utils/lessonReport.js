import {
  CHAPTERS,
  getChapterForRule,
  getLessonNumber,
  getNextLessonKey,
} from '../data/chapters';
import { getRuleByKey } from '../data/rules';
import { WEAKNESS_TYPES } from './progress';
import { NO_ROOT_GROUP, NO_ROOT_TITLE, stripDiacritics } from './vocab';

/** Quiz question type → weakness category (see `WEAKNESS_LABEL`). */
const CATEGORY = { rootMeaning: 'meaning', structureMeaning: 'form', rule: 'rule' };

function emptyByType() {
  return Object.fromEntries(WEAKNESS_TYPES.map((type) => [type, { asked: 0, missed: 0 }]));
}

function emptyAnswers() {
  return Object.fromEntries(WEAKNESS_TYPES.map((type) => [type, []]));
}

/**
 * An answered question as the report shows it: the word, what was chosen,
 * what was right and whether the learner got it (`right`). `question` is
 * `{ arabic, context, prompt, options, correctIndex, rule }`.
 */
function toAnswer(question, chosenIndex, key, right) {
  return {
    key,
    right: Boolean(right),
    arabic: question.arabic,
    context: question.context ?? null,
    prompt: question.prompt ?? null,
    dimension: question.rule?.dimension ?? null,
    chosen: question.options?.[chosenIndex] ?? null,
    correct: question.options?.[question.correctIndex] ?? null,
  };
}

/** A vocab entry as a report word tile, in its marfu form when one was seen. */
function toReportWord(entry) {
  return {
    key: entry.key,
    text: entry.nomText ?? entry.text,
    root: entry.root,
    partOfSpeech: entry.partOfSpeech,
    gloss: entry.gloss,
    firstSeenAt: entry.firstSeenAt ?? 0,
  };
}

function wordsFirstMetIn(vocabEntries, ruleKeys) {
  return Object.values(vocabEntries ?? {})
    .filter((entry) => ruleKeys.has(entry.ruleKey))
    .map(toReportWord)
    .sort((a, b) => a.firstSeenAt - b.firstSeenAt);
}

/** Words first collected in this lesson, one per lemma, in the order they were met. */
export function lessonNewWords(vocabEntries, ruleKey) {
  return wordsFirstMetIn(vocabEntries, new Set([ruleKey]));
}

/**
 * Words first collected in any of `lessonKeys`, grouped by root as
 * `[{ key, root, title, words }]`: roots in the order they were first met,
 * rootless words last.
 */
export function chapterNewWords(vocabEntries, lessonKeys) {
  const groups = new Map();
  const rootless = [];
  for (const word of wordsFirstMetIn(vocabEntries, new Set(lessonKeys))) {
    if (!word.root) {
      rootless.push(word);
      continue;
    }
    if (!groups.has(word.root)) {
      groups.set(word.root, { key: word.root, root: word.root, title: word.root, words: [] });
    }
    groups.get(word.root).words.push(word);
  }
  const list = [...groups.values()];
  if (rootless.length > 0) {
    list.push({ key: NO_ROOT_GROUP, root: null, title: NO_ROOT_TITLE, words: rootless });
  }
  return list;
}

function ratio(right, total) {
  return total > 0 ? right / total : null;
}

/**
 * How the learner did in one lesson, from its saved quiz stream:
 * `{ key, number, title, simpleTitle, titleArabic, words, roots, asked,
 *    firstTry, firstTryTotal, accuracy, byType, answersByType, hasQuiz }`.
 * `roots` is a Set of the roots on the cards the learner saw;
 * `answersByType` lists each category's answered questions.
 */
export function lessonReport(progress, ruleKey) {
  const rule = getRuleByKey(ruleKey);
  const saved = progress?.lessons?.[ruleKey];
  const stream = saved?.quiz?.stream ?? [];
  const shown = stream.slice(0, saved?.revealed ?? stream.length);

  const cards = shown.filter((e) => e.kind === 'card');
  const roots = new Set(cards.map((e) => progress?.seen?.[e.ref]).filter(Boolean));
  const answered = stream.filter((e) => e.kind === 'quiz' && e.answered);
  const firsts = answered.filter((e) => !e.followUp);
  const firstTry = firsts.filter((e) => e.answered.correct).length;

  const byType = emptyByType();
  const answersByType = emptyAnswers();
  for (const entry of answered) {
    const category = CATEGORY[entry.type];
    const bucket = byType[category];
    if (!bucket) continue;
    bucket.asked += 1;
    if (!entry.answered.correct) bucket.missed += 1;
    answersByType[category].push(
      toAnswer(entry, entry.answered.chosen, entry.key, entry.answered.correct)
    );
  }

  return {
    key: ruleKey,
    number: getLessonNumber(ruleKey),
    title: rule?.title ?? null,
    simpleTitle: rule?.simpleTitle ?? rule?.title ?? ruleKey,
    titleArabic: rule?.titleArabic ?? null,
    words: cards.length,
    roots,
    asked: answered.length,
    firstTry,
    firstTryTotal: firsts.length,
    accuracy: ratio(firstTry, firsts.length),
    byType,
    answersByType,
    hasQuiz: answered.length > 0,
  };
}

/** Practice question kinds in the order the report lists them. */
export const PRACTICE_KINDS = ['weak', 'review', 'new', 'cross'];

/**
 * How one practice sitting went. `questions` are the session's
 * `{ kind, type, display }` questions and `answers` maps question index to
 * `{ chosen, correct }`. Returns `{ total, correct, accuracy, newWords,
 * byType, byKind, answersByType, answersByKind }`, where `byKind` is
 * `{ [kind]: { asked, missed } }` and the `answers*` lists hold each bucket's
 * answered questions.
 */
export function practiceReport(questions, answers) {
  const byType = emptyByType();
  const byKind = Object.fromEntries(PRACTICE_KINDS.map((kind) => [kind, { asked: 0, missed: 0 }]));
  const answersByType = emptyAnswers();
  const answersByKind = Object.fromEntries(PRACTICE_KINDS.map((kind) => [kind, []]));
  let correct = 0;
  questions.forEach((q, i) => {
    const answer = answers[i];
    if (!answer) return;
    if (answer.correct) correct += 1;
    const detail = q.display ? toAnswer(q.display, answer.chosen, `q:${i}`, answer.correct) : null;
    const category = CATEGORY[q.type];
    for (const [bucket, list] of [
      [byType[category], answersByType[category]],
      [byKind[q.kind], answersByKind[q.kind]],
    ]) {
      if (!bucket) continue;
      bucket.asked += 1;
      if (!answer.correct) bucket.missed += 1;
      if (detail) list.push(detail);
    }
  });
  return {
    total: questions.length,
    correct,
    accuracy: ratio(correct, questions.length),
    newWords: questions.filter((q) => q.kind === 'new' || q.kind === 'cross').length,
    byType,
    byKind,
    answersByType,
    answersByKind,
  };
}

/**
 * The round's new words (`new` and `cross` questions) as report word tiles,
 * one per lemma in question order, in their marfu form when one is known.
 */
export function practiceNewWords(questions, vocabEntries) {
  const seen = new Set();
  const words = [];
  for (const q of questions) {
    if (q.kind !== 'new' && q.kind !== 'cross') continue;
    const itemWords = q.item?.words ?? [];
    const word = itemWords.find((w) => w.root) ?? itemWords[0];
    if (!word?.text) continue;
    const key = word.lemma ? `lemma:${word.lemma}` : `text:${stripDiacritics(word.text)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = vocabEntries?.[key];
    const nom = String(word.grammar?.nominalCase ?? '').includes('NOM') ? word.text : null;
    words.push({
      key,
      text: entry?.nomText ?? nom ?? entry?.text ?? word.text,
      root: word.root ?? entry?.root ?? null,
      partOfSpeech: word.partOfSpeech ?? entry?.partOfSpeech ?? null,
      gloss: word.gloss ?? entry?.gloss ?? null,
    });
  }
  return words;
}

/** The category with the highest share of misses, or null when nothing was missed. */
function weakestCategory(byType) {
  let worst = null;
  for (const type of WEAKNESS_TYPES) {
    const { asked, missed } = byType[type];
    if (!missed) continue;
    const share = missed / asked;
    if (!worst || share > worst.share) worst = { type, share, asked, missed };
  }
  return worst;
}

/**
 * Every lesson in a chapter plus totals:
 * `{ key, number, title, simpleTitle, titleArabic, lessons, totals }` where
 * `totals` is `{ words, roots, asked, firstTry, firstTryTotal, accuracy,
 * byType, answersByType, weakest }`; each answer carries its `lessonNumber`.
 */
export function chapterReport(progress, chapterKey, hiddenRuleKeys = null) {
  const index = CHAPTERS.findIndex((c) => c.key === chapterKey);
  const chapter = CHAPTERS[index];
  if (!chapter) return null;
  const hidden = new Set(hiddenRuleKeys ?? []);
  const lessons = chapter.lessonKeys
    .filter((key) => !hidden.has(key) && getRuleByKey(key))
    .map((key) => lessonReport(progress, key));

  const roots = new Set();
  const byType = emptyByType();
  const answersByType = emptyAnswers();
  const totals = { words: 0, asked: 0, firstTry: 0, firstTryTotal: 0 };
  for (const lesson of lessons) {
    totals.words += lesson.words;
    totals.asked += lesson.asked;
    totals.firstTry += lesson.firstTry;
    totals.firstTryTotal += lesson.firstTryTotal;
    for (const root of lesson.roots) roots.add(root);
    for (const type of WEAKNESS_TYPES) {
      byType[type].asked += lesson.byType[type].asked;
      byType[type].missed += lesson.byType[type].missed;
      for (const answer of lesson.answersByType[type]) {
        answersByType[type].push({
          ...answer,
          key: `${lesson.key}:${answer.key}`,
          lessonNumber: lesson.number,
        });
      }
    }
  }

  return {
    key: chapter.key,
    number: index + 1,
    title: chapter.title ?? null,
    simpleTitle: chapter.simpleTitle ?? chapter.title ?? chapter.key,
    titleArabic: chapter.titleArabic ?? null,
    lessons,
    totals: {
      ...totals,
      roots,
      accuracy: ratio(totals.firstTry, totals.firstTryTotal),
      byType,
      answersByType,
      weakest: weakestCategory(byType),
    },
  };
}

/**
 * Where the learner goes after a lesson: `{ nextKey, sameChapter, chapter,
 * nextChapter }`. `chapter` / `nextChapter` are `{ key, number, ... }`
 * chapter entries (with `number` 1-based), or null.
 */
export function nextStep(ruleKey, hiddenRuleKeys = null, hiddenChapterKeys = null) {
  const nextKey = getNextLessonKey(ruleKey, hiddenRuleKeys, hiddenChapterKeys);
  const chapter = withNumber(getChapterForRule(ruleKey));
  const nextChapter = nextKey ? withNumber(getChapterForRule(nextKey)) : null;
  return {
    nextKey,
    sameChapter: Boolean(nextChapter && chapter && nextChapter.key === chapter.key),
    chapter,
    nextChapter,
  };
}

/** The chapter after `chapterKey` that still has a visible lesson, or null. */
export function nextChapterAfter(chapterKey, hiddenRuleKeys = null, hiddenChapterKeys = null) {
  const chapter = CHAPTERS.find((c) => c.key === chapterKey);
  const lastKey = chapter?.lessonKeys[chapter.lessonKeys.length - 1];
  if (!lastKey) return null;
  const { nextKey, nextChapter } = nextStep(lastKey, hiddenRuleKeys, hiddenChapterKeys);
  if (!nextChapter || nextChapter.key === chapterKey) return null;
  return { ...nextChapter, firstKey: nextKey };
}

function withNumber(chapter) {
  if (!chapter) return null;
  return { ...chapter, number: CHAPTERS.findIndex((c) => c.key === chapter.key) + 1 };
}
