/**
 * Turns a server quiz item into one displayable question. Shared by the
 * inline lesson quiz and the Practice tab.
 *
 * The two meaning questions look identical to the learner ("What does this
 * mean?") — only what varies between the options differs — so they are never
 * told which axis is being tested.
 */

export const QUESTION_TYPES = ['rootMeaning', 'structureMeaning', 'rule'];

/** Learner-facing names for rule dimensions (matches the lesson chips). */
export const DIMENSION_LABELS = {
  pos: 'Word type',
  case: "I'raab",
  gender: 'Jins (gender)',
  number: "'Adad (number)",
  definiteness: "Wus'at (definiteness)",
};

export function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function hasQuestion(item, type) {
  const q = item?.questions?.[type];
  if (!q) return false;
  if (type === 'rule') return Boolean(q.correct && q.options?.length > 1);
  return Boolean(q.correct && q.distractors?.length >= 3);
}

function capitalize(text) {
  const s = String(text ?? '');
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/**
 * `{ type, ref, arabic, prompt, options, correctIndex, rule }`, or null when
 * the item can't ask this type. Meaning options are shuffled; rule options
 * keep their fixed order (Marfu / Mansub / Majrur reads as a scale).
 */
export function buildQuestion(item, type, { rule: ruleOverride } = {}) {
  if (!item) return null;
  if (type === 'rule') {
    const rule = ruleOverride ?? item.questions?.rule;
    if (!rule?.correct || !(rule.options?.length > 1)) return null;
    const label = DIMENSION_LABELS[rule.dimension] ?? 'Rule';
    return {
      type,
      ref: item.phraseRef,
      arabic: rule.word || item.arabic,
      context: rule.word && rule.word !== item.arabic ? item.arabic : null,
      prompt: rule.prompt
        ? rule.prompt.replace(rule.word, 'this word')
        : `${label}?`,
      options: rule.options,
      correctIndex: rule.options.indexOf(rule.correct),
      rule,
    };
  }
  const q = item.questions?.[type];
  if (!q?.correct || !(q.distractors?.length >= 3)) return null;
  const options = shuffle([q.correct, ...q.distractors.slice(0, 3)].map(capitalize));
  return {
    type,
    ref: item.phraseRef,
    arabic: item.arabic,
    context: null,
    prompt: 'What does this mean?',
    options,
    correctIndex: options.indexOf(capitalize(q.correct)),
    rule: null,
  };
}

/** One line shown after a wrong answer, explaining what to look at. */
export function missExplanation(item, question) {
  const correct = question.options[question.correctIndex];
  if (question.type === 'rule') {
    const label = DIMENSION_LABELS[question.rule?.dimension] ?? 'The answer';
    return `${label}: ${correct}.`;
  }
  if (question.type === 'rootMeaning' && item?.rootGloss) {
    return `The root carries the meaning "${item.rootGloss}". It means: ${correct}.`;
  }
  if (question.type === 'structureMeaning') {
    return `Look at the form of the word. It means: ${correct}.`;
  }
  return `It means: ${correct}.`;
}
