import AsyncStorage from '@react-native-async-storage/async-storage';

import { CHAPTERS, getLessonNumber } from '../data/chapters';
import { getRuleByKey } from '../data/rules';
import { DIMENSION_LABELS } from './quizQuestions';

/** Learner-facing name of each miss type: root meaning, word form, grammar rule. */
export const WEAKNESS_LABEL = { meaning: 'Root meaning', form: 'Word form', rule: 'Grammar' };

export const WEAKNESS_TYPES = ['meaning', 'form', 'rule'];

/** What each weakness category tests — shared by Vocab → Weak and the reports. */
export const WEAKNESS_DEFINITION = {
  meaning: 'The core idea behind the root letters.',
  form: 'How a specific form of the root translates.',
  rule: 'Reading a word\'s case, gender, number or definiteness.',
};

/** What each weakness category means, shown when the learner picks it. */
export const WEAKNESS_INFO = {
  meaning: 'The core idea of the root letters.',
  form: 'How this exact word form translates.',
  rule: 'The word\'s case, gender, number or definiteness.',
};

function teaches(rule, dimension) {
  return (
    rule?.quiz?.ruleDimension === dimension ||
    (Array.isArray(rule?.quiz?.teaches) && rule.quiz.teaches.includes(dimension))
  );
}

function firstLessonFor(dimension) {
  if (!dimension) return null;
  for (const chapter of CHAPTERS) {
    for (const key of chapter.lessonKeys) {
      if (getRuleByKey(key)?.quiz?.ruleDimension === dimension) return key;
    }
  }
  return null;
}

/**
 * The lesson that teaches a grammar miss: `{ key, number, title,
 * titleArabic, simpleTitle }`, or null. The lesson the question was asked in
 * wins only if it teaches the dimension; otherwise the first lesson that does.
 */
export function grammarLesson(lessonKey, dimension) {
  const asked = lessonKey ? getRuleByKey(lessonKey) : null;
  const rule =
    (asked && (!dimension || teaches(asked, dimension)) ? asked : null) ??
    getRuleByKey(firstLessonFor(dimension)) ??
    asked;
  if (!rule) return null;
  return {
    key: rule.key,
    number: getLessonNumber(rule.key),
    title: rule.title ?? null,
    titleArabic: rule.titleArabic ?? null,
    simpleTitle: rule.simpleTitle ?? rule.title ?? rule.key,
  };
}

const STORAGE_KEY = '@saahibi/progress';
const MAX_SEEN = 6000;
const MAX_RECENT_PRACTICE = 60;
const MAX_ROOT_MISSES = 3;

/** Tunables for how answers turn into weak marks. */
export const MASTERY_RULES = {
  /** A weak area recovers after this many correct answers in a row. */
  recoverStreak: 2,
  /** A missed word meaning recovers after this many right answers on it. */
  meaningRecover: 1,
  /**
   * A form or grammar miss is a skill, not a word: it clears from every
   * word after this many right answers on the skill, on any word, in any order.
   */
  skillClear: 2,
};

/**
 * Everything the learner has done, in one stored object:
 *
 *   lastRuleKey
 *   lessons[ruleKey]: { index, revealed, total, updatedAt, quiz, completedAt }
 *     `index` / `revealed` are positions in the lesson's card-and-quiz stream;
 *     `quiz` is the inline quiz state (see `utils/inlineQuiz.js`).
 *   mastery: { roots: { [root]: tally }, structures: { [ruleKey]: tally },
 *              rules: { [dimension]: tally } }
 *     a tally is `{ correct, wrong, streak, lastAt, confused? }`; rule tallies
 *     keep `confused: { 'Mansub>Majrur': n }` (correct > chosen).
 *   mastery.rootDetail: { [root]: { meaning, form, rule, all, misses, openSkills } } —
 *     every question asked about a root, by type, plus its last few misses
 *     `{ type, word, ref, correct, chosen, dimension?, lessonKey?, ruleKey?, at }`.
 *     `openSkills: { 'form:<ruleKey>' | 'rule:<dimension>': { base, at } }`
 *     are form / grammar misses on this root, with the skill's right-answer
 *     count at the time (`base`).
 *   seen: { [phraseRef]: root | null } — cards the learner has been shown.
 *   practice: { recentIds, sessions }
 */
export const EMPTY_PROGRESS = {
  lastRuleKey: null,
  lessons: {},
  mastery: { roots: {}, structures: {}, rules: {}, rootDetail: {} },
  seen: {},
  practice: { recentIds: [], sessions: 0 },
};

function isObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function normalize(parsed) {
  if (!isObject(parsed)) return EMPTY_PROGRESS;
  const mastery = isObject(parsed.mastery) ? parsed.mastery : {};
  const practice = isObject(parsed.practice) ? parsed.practice : {};
  return {
    lastRuleKey: parsed.lastRuleKey ?? null,
    lessons: isObject(parsed.lessons) ? parsed.lessons : {},
    mastery: {
      roots: isObject(mastery.roots) ? mastery.roots : {},
      structures: isObject(mastery.structures) ? mastery.structures : {},
      rules: isObject(mastery.rules) ? mastery.rules : {},
      rootDetail: isObject(mastery.rootDetail) ? mastery.rootDetail : {},
    },
    seen: isObject(parsed.seen) ? parsed.seen : {},
    practice: {
      recentIds: Array.isArray(practice.recentIds) ? practice.recentIds : [],
      sessions: Number(practice.sessions) || 0,
    },
  };
}

export async function loadProgress() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? normalize(JSON.parse(raw)) : EMPTY_PROGRESS;
  } catch {
    return EMPTY_PROGRESS;
  }
}

export async function saveProgress(progress) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
}

export function isLessonComplete(progress, ruleKey) {
  return Boolean(progress?.lessons?.[ruleKey]?.completedAt);
}

/** True once the learner has revealed every entry in the lesson stream. */
export function isLessonFinished(entry) {
  return Boolean(entry && entry.total > 0 && entry.revealed >= entry.total);
}

const EMPTY_TALLY = { correct: 0, wrong: 0, streak: 0, lastAt: 0 };

export function bumpTally(tally, correct, now = Date.now()) {
  const base = tally ?? EMPTY_TALLY;
  return {
    ...base,
    correct: base.correct + (correct ? 1 : 0),
    wrong: base.wrong + (correct ? 0 : 1),
    streak: correct ? base.streak + 1 : 0,
    lastAt: now,
    ...(correct ? null : { missBase: base.correct }),
  };
}

/**
 * Right answers still needed on a form / grammar skill since its last miss
 * (on any word, in any order), or 0 when it is not weak.
 */
export function skillToClear(tally) {
  if (!tally?.wrong) return 0;
  return Math.max(0, MASTERY_RULES.skillClear - (tally.correct - (tally.missBase ?? 0)));
}

function weakSkills(group) {
  return Object.entries(group ?? {})
    .filter(([, tally]) => skillToClear(tally) > 0)
    .sort((a, b) => (b[1].lastAt ?? 0) - (a[1].lastAt ?? 0))
    .map(([key]) => key);
}

/** 'weak' | null. */
export function tallyState(tally, recover = MASTERY_RULES.recoverStreak) {
  if (!tally || tally.correct + tally.wrong === 0) return null;
  return tally.wrong > 0 && tally.streak < recover ? 'weak' : null;
}

function keysInState(group, state, recover) {
  return Object.entries(group ?? {})
    .filter(([, tally]) => tallyState(tally, recover) === state)
    .sort((a, b) => (b[1].lastAt ?? 0) - (a[1].lastAt ?? 0))
    .map(([key]) => key);
}

export function weakAreas(mastery) {
  return {
    roots: keysInState(mastery?.roots, 'weak', MASTERY_RULES.meaningRecover),
    structures: weakSkills(mastery?.structures),
    rules: weakSkills(mastery?.rules),
  };
}

/** The learner's most frequent mix-up on a rule dimension, e.g. `['Mansub', 'Majrur']`. */
export function topConfusion(tally) {
  const entries = Object.entries(tally?.confused ?? {});
  if (entries.length === 0) return null;
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0].split('>');
}

const DETAIL_KEY = { rootMeaning: 'meaning', structureMeaning: 'form', rule: 'rule' };

function formRuleKeys(item) {
  return (item.relatedRules ?? [item.ruleKey]).filter((key) => key && key !== 'practice');
}

/** The skill tally behind an open-skill key. */
function skillTally(mastery, key) {
  const [kind, name] = key.split(':');
  return kind === 'form' ? mastery?.structures?.[name] : mastery?.rules?.[name];
}

function bumpRootDetail(detail, question, correct, now, mastery) {
  const key = DETAIL_KEY[question.type];
  const base = detail ?? { misses: [] };
  const next = {
    ...base,
    all: bumpTally(base.all, correct, now),
    [key]: bumpTally(base[key], correct, now),
  };
  if (!correct) {
    const rule = question.rule ?? question.item.questions?.rule;
    const miss = {
      type: key,
      word: question.word ?? question.item.arabic ?? null,
      ref: question.item.phraseRef ?? null,
      correct: question.correctText ?? (key === 'rule' ? rule?.correct : null) ?? null,
      chosen: question.chosen ?? null,
      at: now,
    };
    if (key === 'rule') {
      miss.dimension = rule?.dimension ?? null;
      miss.lessonKey = question.lessonKey ?? null;
    }
    if (key === 'form') miss.ruleKey = question.item.relatedRules?.[0] ?? question.item.ruleKey ?? null;
    next.misses = [miss, ...(base.misses ?? [])].slice(0, MAX_ROOT_MISSES);

    const skills =
      key === 'form'
        ? formRuleKeys(question.item).map((ruleKey) => `form:${ruleKey}`)
        : key === 'rule' && miss.dimension
          ? [`rule:${miss.dimension}`]
          : [];
    if (skills.length > 0) {
      next.openSkills = { ...(base.openSkills ?? {}) };
      for (const skill of skills) {
        next.openSkills[skill] = { base: skillTally(mastery, skill)?.correct ?? 0, at: now };
      }
    }
  }
  return next;
}

/**
 * Fold one answered question into mastery. `question` is
 * `{ type: 'rootMeaning'|'structureMeaning'|'rule', item, rule?, chosen,
 *    correctText?, word?, lessonKey? }`.
 */
export function applyAnswer(mastery, question, correct, now = Date.now()) {
  const next = {
    roots: { ...mastery.roots },
    structures: { ...mastery.structures },
    rules: { ...mastery.rules },
    rootDetail: { ...(mastery.rootDetail ?? {}) },
  };
  const { type, item } = question;
  const missWord = correct ? null : { missWord: question.word ?? item?.arabic ?? null };
  if (type === 'rootMeaning' && item.root) {
    next.roots[item.root] = bumpTally(next.roots[item.root], correct, now);
  } else if (type === 'structureMeaning') {
    for (const ruleKey of formRuleKeys(item)) {
      next.structures[ruleKey] = { ...bumpTally(next.structures[ruleKey], correct, now), ...missWord };
    }
  } else if (type === 'rule') {
    const rule = question.rule ?? item.questions?.rule;
    if (rule?.dimension) {
      const tally = { ...bumpTally(next.rules[rule.dimension], correct, now), ...missWord };
      if (!correct && question.lessonKey) tally.lessonKey = question.lessonKey;
      if (!correct && question.chosen) {
        const key = `${rule.correct}>${question.chosen}`;
        tally.confused = { ...(tally.confused ?? {}), [key]: (tally.confused?.[key] ?? 0) + 1 };
      }
      next.rules[rule.dimension] = tally;
    }
  }
  if (item?.root && DETAIL_KEY[type]) {
    next.rootDetail[item.root] = bumpRootDetail(next.rootDetail[item.root], question, correct, now, next);
  }
  return next;
}

/**
 * Form / grammar skills missed on this root that still need right answers,
 * newest first: `[{ key, kind, name, label, done, need, at }]`.
 */
export function openSkillGaps(mastery, root) {
  const open = mastery?.rootDetail?.[root]?.openSkills ?? {};
  const need = MASTERY_RULES.skillClear;
  return Object.entries(open)
    .map(([key, { base, at }]) => {
      const [kind, name] = key.split(':');
      const done = Math.max(0, (skillTally(mastery, key)?.correct ?? 0) - base);
      const label =
        kind === 'form'
          ? `${getRuleByKey(name)?.simpleTitle ?? name} form`
          : (DIMENSION_LABELS[name] ?? 'Grammar');
      return { key, kind, name, label, done, need, at };
    })
    .filter((gap) => gap.done < need)
    .sort((a, b) => b.at - a.at);
}

function meaningWeak(mastery, root) {
  const detail = mastery?.rootDetail?.[root];
  return (
    tallyState(detail ? detail.meaning : mastery?.roots?.[root], MASTERY_RULES.meaningRecover) === 'weak'
  );
}

/** Whether a recorded miss is still behind the root's weakness. */
function missIsOpen(miss, gaps, meaningOpen) {
  if (miss.type === 'meaning') return meaningOpen;
  if (miss.type === 'rule') return gaps.some((g) => g.kind === 'rule' && g.name === miss.dimension);
  return gaps.some((g) => g.kind === 'form' && g.name === miss.ruleKey);
}

/**
 * 'weak' | null for one root. A meaning miss keeps it weak until the next
 * right meaning answer on the root; a form or grammar miss until that skill
 * has 2 more right answers on any word.
 */
export function rootStatus(mastery, root) {
  return meaningWeak(mastery, root) || openSkillGaps(mastery, root).length > 0 ? 'weak' : null;
}

function capitalize(text) {
  const s = String(text ?? '');
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/**
 * One sentence for a miss: what was chosen and what was right.
 * `labeled` prefixes the skill name. Leave it off where the headline
 * already names that skill.
 */
export function missText(miss, { labeled = true } = {}) {
  if (!miss) return null;
  const chose = miss.chosen ? `chose "${miss.chosen}"` : 'missed it';
  const right = miss.correct ? `, it was "${miss.correct}"` : '';
  if (miss.type === 'rule') {
    const label = DIMENSION_LABELS[miss.dimension] ?? WEAKNESS_LABEL.rule;
    const body = `${miss.chosen ? `chose ${miss.chosen}` : 'missed it'}${
      miss.correct ? `, it was ${miss.correct}` : ''
    }`;
    return labeled ? `${label}: ${body}` : capitalize(body);
  }
  const body = `${chose}${right}`;
  if (!labeled) return capitalize(body);
  return `${WEAKNESS_LABEL[miss.type] ?? WEAKNESS_LABEL.meaning}: ${body}`;
}

/**
 * Everything the Vocab screens show about a root:
 * `{ status, line, headline, misses, clear }`. Only weak roots carry a
 * headline, line and misses. `misses` are only the ones still open; `clear`
 * is set when the newest open problem is a skill: `{ label, done, need }`.
 */
export function rootInsight(mastery, root) {
  const status = rootStatus(mastery, root);
  if (status !== 'weak') {
    return {
      status: null,
      headline: null,
      line: null,
      misses: [],
      clear: null,
      categories: new Set(),
    };
  }
  const detail = mastery?.rootDetail?.[root];
  const gaps = openSkillGaps(mastery, root);
  const meaningOpen = meaningWeak(mastery, root);
  const misses = (detail?.misses ?? []).filter((miss) => missIsOpen(miss, gaps, meaningOpen));
  const categories = new Set(gaps.map((g) => g.kind));
  if (meaningOpen) categories.add('meaning');

  const latest = misses[0];
  const gap = gaps[0];
  const skillFirst = gap && (!meaningOpen || !latest || latest.type !== 'meaning');
  if (skillFirst) {
    const skillMiss = misses.find((m) => m.type !== 'meaning');
    return {
      status,
      headline: `Weak: ${gap.label}`,
      line: missText(skillMiss) ?? 'Missed recently',
      misses,
      clear: { label: gap.label, done: gap.done, need: gap.need },
      categories,
    };
  }
  return {
    status,
    headline: `Weak: ${WEAKNESS_LABEL[latest?.type] ?? WEAKNESS_LABEL.meaning}`,
    line: missText(latest) ?? 'Missed recently',
    misses,
    clear: null,
    categories,
  };
}

/**
 * Open misses of one type (`meaning` | `form` | `rule`) across every weak
 * root, newest first: `[{ root, word, chosen, correct, dimension, lessonKey, at }]`.
 */
export function categoryMisses(mastery, type) {
  const out = [];
  for (const root of Object.keys(mastery?.rootDetail ?? {})) {
    const { misses } = rootInsight(mastery, root);
    for (const miss of misses) {
      if (miss.type === type) out.push({ ...miss, root });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Add cards to `seen`, dropping the oldest entries past the cap. */
export function addSeen(seen, entries) {
  let changed = false;
  const next = { ...seen };
  for (const { phraseRef, root } of entries) {
    if (!phraseRef) continue;
    if (phraseRef in next && (next[phraseRef] || !root)) continue;
    next[phraseRef] = root ?? null;
    changed = true;
  }
  if (!changed) return seen;
  const keys = Object.keys(next);
  if (keys.length > MAX_SEEN) {
    for (const key of keys.slice(0, keys.length - MAX_SEEN)) delete next[key];
  }
  return next;
}

export function knownRoots(seen) {
  return [...new Set(Object.values(seen ?? {}).filter(Boolean))];
}

export function pushRecentPractice(practice, ids) {
  const recentIds = [...ids, ...practice.recentIds.filter((id) => !ids.includes(id))].slice(
    0,
    MAX_RECENT_PRACTICE
  );
  return { recentIds, sessions: practice.sessions + 1 };
}
