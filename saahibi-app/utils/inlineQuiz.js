import { buildQuestion, hasQuestion, QUESTION_TYPES } from './quizQuestions';

/**
 * The inline lesson quiz, as pure state transitions.
 *
 * A lesson is a *stream* of entries the learner reveals one at a time:
 *   { key, kind: 'card', ref, reserve? }      — an example card
 *   { key, kind: 'quiz', type, ref, options, correctIndex, ..., answered }
 *
 * Quizzes are planned into the not-yet-revealed part of the stream, a random
 * 3–5 cards after the previous one, about cards the learner will have seen by
 * then. A quiz never splits a set (consecutive cards sharing a lemma, like one
 * word's NOM / ACC / GEN); it moves to the end of the set instead. A wrong
 * answer adds that question type to `pendingTypes` and plans a follow-up of
 * the same type a card or two later; once the lesson's cards run out,
 * follow-ups bring in a reserve root (its set of cards, then a quiz on it).
 *
 * The lesson is complete when every lesson card is revealed, every question
 * type the lesson offers has been answered correctly, nothing is pending, and
 * no revealed quiz is unanswered.
 */

export const MIN_GAP = 3;
export const MAX_GAP = 5;
const FOLLOW_UP_GAP = 2;
const RECENT_WINDOW = 6;

function isPlanned(entry) {
  return entry.kind === 'quiz' && !entry.answered;
}

/** Entries older versions brought in from earlier lessons. */
function isFromEarlierLesson(entry) {
  return Boolean(entry.earlier || entry.review);
}

function randomGap() {
  return MIN_GAP + Math.floor(Math.random() * (MAX_GAP - MIN_GAP + 1));
}

export function lessonSignature(cards) {
  if (cards.length === 0) return '0';
  return `${cards.length}:${cards[0].phraseRef}:${cards[cards.length - 1].phraseRef}`;
}

/** Cards sharing a lemma (e.g. one word's NOM / ACC / GEN) form a set. */
function setOf(card) {
  return card?.lemma ?? null;
}

export function createQuizState(cards) {
  return {
    sig: lessonSignature(cards),
    stream: cards.map((card) => ({
      key: `c:${card.phraseRef}`,
      kind: 'card',
      ref: card.phraseRef,
      set: setOf(card),
    })),
    pendingTypes: [],
    passedTypes: [],
    asked: {},
    nextGap: randomGap(),
    seq: 0,
    completed: false,
  };
}

/**
 * Saved state if it still matches the lesson's cards, as
 * `{ state, revealed, index }`, else null. Card entries get their set key
 * back, quizzes planned past `revealed` are dropped so they are re-planned
 * at a set boundary, and entries from earlier lessons are dropped
 * everywhere, with `revealed` / `index` shifted to match.
 */
export function restoreQuizState(saved, cards, reserveCards = [], revealed = 0, index = 0) {
  if (!saved || saved.sig !== lessonSignature(cards) || !Array.isArray(saved.stream)) return null;
  const byRef = new Map();
  for (const card of [...cards, ...reserveCards]) byRef.set(card.phraseRef, card);
  let keptRevealed = 0;
  let keptBeforeIndex = 0;
  const stream = [];
  saved.stream.forEach((e, i) => {
    if (isFromEarlierLesson(e)) return;
    if (i >= revealed && isPlanned(e)) return;
    if (i < revealed) keptRevealed += 1;
    if (i < index) keptBeforeIndex += 1;
    stream.push(e.kind === 'card' && !('set' in e) ? { ...e, set: setOf(byRef.get(e.ref)) } : e);
  });
  const { pendingReviews, ...rest } = saved;
  const nextRevealed = Math.max(1, Math.min(keptRevealed, stream.length));
  return {
    state: {
      asked: {},
      pendingTypes: [],
      passedTypes: [],
      seq: 0,
      ...rest,
      stream,
    },
    revealed: nextRevealed,
    index: Math.min(keptBeforeIndex, nextRevealed - 1),
  };
}

function lessonItems(items) {
  return Object.values(items ?? {}).filter((item) => item.pool !== 'reserve');
}

/** Question types this lesson can ask (from its shown cards). */
export function requiredTypes(items) {
  const lesson = lessonItems(items);
  return QUESTION_TYPES.filter((type) => lesson.some((item) => hasQuestion(item, type)));
}

function cardRefsBefore(stream, position) {
  const refs = [];
  for (let i = 0; i < Math.min(position, stream.length); i += 1) {
    if (stream[i].kind === 'card') refs.push(stream[i].ref);
  }
  return refs;
}

function askedKey(type, ref) {
  return `${type}|${ref}`;
}

/** Pick a card for `type` among `refs`: unasked and recent first. */
function pickRef(state, items, type, refs, { exclude } = {}) {
  const usable = refs.filter((ref) => ref !== exclude && hasQuestion(items[ref], type));
  if (usable.length === 0) return null;
  const unasked = usable.filter((ref) => !state.asked[askedKey(type, ref)]);
  const pool = unasked.length > 0 ? unasked : usable;
  const recent = pool.slice(-RECENT_WINDOW);
  return recent[Math.floor(Math.random() * recent.length)];
}

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function lastQuizType(stream, before) {
  const index = lastQuizIndex(stream, before);
  return index >= 0 ? stream[index].type : null;
}

/**
 * Which question type the next quiz at stream `position` should ask: never
 * the previous quiz's type unless the lesson offers only one. A pending
 * retry first, then a type not yet passed, then the least-asked type (ties
 * at random).
 */
function nextType(state, items, refs, position) {
  const offered = QUESTION_TYPES.filter((type) =>
    refs.some((ref) => hasQuestion(items[ref], type))
  );
  if (offered.length === 0) return null;
  const last = lastQuizType(state.stream, position);
  const choices = offered.length > 1 ? offered.filter((t) => t !== last) : offered;
  const pending = state.pendingTypes.filter((t) => choices.includes(t));
  if (pending.length > 0) return pending[0];
  const count = (type) =>
    state.stream.filter((e) => e.kind === 'quiz' && e.type === type).length;
  const uncovered = choices.filter((t) => !state.passedTypes.includes(t));
  if (uncovered.length > 0) return pickOne(uncovered);
  const fewest = Math.min(...choices.map(count));
  return pickOne(choices.filter((t) => count(t) === fewest));
}

/** Identifies a question's content independent of option order. */
function questionSig(question) {
  return `${question.options[question.correctIndex]}#${[...question.options].sort().join('|')}`;
}

function makeQuizEntry(state, items, type, ref, extra = {}) {
  const question = buildQuestion(items[ref], type);
  if (!question) return null;
  return quizEntry(state, type, ref, question, extra);
}

/** A quiz of `type` at `position`, or null. */
function planSlot(state, items, type, refs, position, extra = {}) {
  const ref = pickRef(state, items, type, refs, extra.pick);
  const entry = ref && makeQuizEntry(state, items, type, ref, extra.entry);
  return entry ? insertAt(state, position, [entry]) : null;
}

function quizEntry(state, type, ref, question, extra) {
  return {
    sig: questionSig(question),
    key: `q:${state.seq + 1}`,
    kind: 'quiz',
    type,
    ref,
    arabic: question.arabic,
    context: question.context,
    prompt: question.prompt,
    options: question.options,
    correctIndex: question.correctIndex,
    rule: question.rule,
    answered: null,
    ...extra,
  };
}

function insertAt(state, position, entries) {
  const stream = [...state.stream];
  stream.splice(position, 0, ...entries);
  const asked = { ...state.asked };
  for (const entry of entries) {
    if (entry.kind === 'quiz') asked[askedKey(entry.type, entry.ref)] = true;
  }
  const quizzes = entries.filter((e) => e.kind === 'quiz').length;
  return { ...state, stream, asked, seq: state.seq + quizzes };
}

/** Whether a quiz may go at `position` without splitting a set. */
function isSetBoundary(stream, position) {
  const prev = stream[position - 1];
  const next = stream[position];
  if (prev?.kind !== 'card' || next?.kind !== 'card') return true;
  return !prev.set || prev.set !== next.set;
}

/** `position`, or the end of the set it falls inside. */
function toSetBoundary(stream, position) {
  let p = position;
  while (p < stream.length && !isSetBoundary(stream, p)) p += 1;
  return p;
}

function hasPlannedQuiz(state, revealed) {
  return state.stream.slice(revealed).some((e) => e.kind === 'quiz');
}

function lastQuizIndex(stream, before) {
  for (let i = Math.min(before, stream.length) - 1; i >= 0; i -= 1) {
    if (stream[i].kind === 'quiz') return i;
  }
  return -1;
}

/** The next unused reserve card that can ask `type`. */
function nextReserveRef(state, items, reserveCards, type) {
  const used = new Set(state.stream.map((e) => e.ref));
  return (
    reserveCards.find(
      (card) => !used.has(card.phraseRef) && hasQuestion(items[card.phraseRef], type)
    )?.phraseRef ?? null
  );
}

/** The unused reserve cards in `ref`'s set, in order (just `ref` if it has none). */
function reserveSetOf(state, reserveCards, ref) {
  const card = reserveCards.find((c) => c.phraseRef === ref);
  const set = setOf(card);
  if (!set) return card ? [card] : [];
  const used = new Set(state.stream.map((e) => e.ref));
  return reserveCards.filter((c) => setOf(c) === set && !used.has(c.phraseRef));
}

/**
 * Rebuild unanswered quizzes whose item changed on the server since they
 * were planned (e.g. regenerated options). Entries stay in place so the
 * revealed count still lines up. Returns `state` itself when nothing changed.
 */
export function refreshQuestions(state, items) {
  if (!state || !items) return state;
  let changed = false;
  const stream = [];
  for (const entry of state.stream) {
    if (entry.kind !== 'quiz' || entry.answered) {
      stream.push(entry);
      continue;
    }
    const question = buildQuestion(items[entry.ref], entry.type);
    const sig = question ? questionSig(question) : null;
    if (!question || sig === entry.sig) {
      stream.push(entry);
      continue;
    }
    changed = true;
    stream.push({
      ...entry,
      sig,
      arabic: question.arabic,
      context: question.context,
      prompt: question.prompt,
      options: question.options,
      correctIndex: question.correctIndex,
      rule: question.rule,
    });
  }
  return changed ? { ...state, stream } : state;
}

/**
 * Lesson state after `revealed` entries are visible. Plans the next quiz into
 * the unrevealed part, or — once everything is revealed — appends what the
 * lesson still needs.
 */
export function planQuiz(state, items, reserveCards, revealed) {
  if (!state || !items || state.completed) return state;
  // A lesson with nothing to ask is only its cards, even if an older session
  // had quizzes saved into the stream.
  if (requiredTypes(items).length === 0) {
    if (!state.stream.some((e) => e.kind === 'quiz')) return state;
    return {
      ...state,
      stream: state.stream.filter((e) => e.kind !== 'quiz'),
      pendingTypes: [],
    };
  }
  if (hasPlannedQuiz(state, revealed)) return state;

  const unrevealedCards = state.stream.slice(revealed).filter((e) => e.kind === 'card').length;

  if (unrevealedCards > 0) {
    // Count the gap past the last quiz, but never plan into the past. A
    // retry that is waiting comes after the short follow-up gap.
    const gap = state.pendingTypes.length > 0 ? FOLLOW_UP_GAP : state.nextGap;
    let position = lastQuizIndex(state.stream, revealed) + 1;
    let cards = 0;
    while (position < state.stream.length && cards < gap) {
      if (state.stream[position].kind === 'card') cards += 1;
      position += 1;
    }
    if (cards < gap && position >= state.stream.length) return state;
    position = toSetBoundary(state.stream, Math.max(position, revealed));
    const refs = cardRefsBefore(state.stream, position);
    const type = nextType(state, items, refs, position);
    if (!type) return state;
    const retry = state.pendingTypes.includes(type);
    const planned = planSlot(state, items, type, refs, position, {
      entry: retry ? { followUp: true } : {},
    });
    if (!planned) return state;
    return { ...planned, nextGap: randomGap() };
  }

  // Everything revealed: ask what's still missing, one question at a time,
  // never the same type twice in a row when another type is available.
  if (revealed < state.stream.length) return state;
  if (state.stream.some((e) => e.kind === 'quiz' && !e.answered)) return state;
  const untested = requiredTypes(items).filter((t) => !state.passedTypes.includes(t));
  if (state.pendingTypes.length === 0 && untested.length === 0) return state;
  const refs = cardRefsBefore(state.stream, state.stream.length);
  const type = nextType(state, items, refs, state.stream.length);
  if (!type) return state;
  const retry = state.pendingTypes.includes(type);
  return appendFor(state, items, reserveCards, type, { preferReserve: retry, followUp: retry });
}

/**
 * Append a quiz of `type` at the end. Follow-ups after the lesson's cards
 * have run out (`preferReserve`) bring in a new root from the reserve — its
 * set of cards, then a quiz on it; otherwise a reserve root is only used once every
 * seen card has been asked.
 */
function appendFor(
  state,
  items,
  reserveCards,
  type,
  { exclude = null, preferReserve = false, followUp = true }
) {
  const refs = cardRefsBefore(state.stream, state.stream.length);
  const unasked = refs.filter(
    (ref) => ref !== exclude && hasQuestion(items[ref], type) && !state.asked[askedKey(type, ref)]
  );
  const extra = followUp ? { followUp: true } : {};
  if (preferReserve || unasked.length === 0) {
    const reserveRef = nextReserveRef(state, items, reserveCards, type);
    if (reserveRef) {
      const quiz = makeQuizEntry(state, items, type, reserveRef, extra);
      if (quiz) {
        const cards = reserveSetOf(state, reserveCards, reserveRef).map((card) => ({
          key: `r:${card.phraseRef}`,
          kind: 'card',
          ref: card.phraseRef,
          set: setOf(card),
          reserve: true,
        }));
        return insertAt(state, state.stream.length, [...cards, quiz]);
      }
    }
  }
  const ref = pickRef(state, items, type, refs, { exclude });
  const entry = ref && makeQuizEntry(state, items, type, ref, extra);
  return entry ? insertAt(state, state.stream.length, [entry]) : state;
}

/**
 * Record an answer on the quiz at stream `index`. Returns the new state; a
 * miss also plans its follow-up.
 */
export function answerQuiz(state, items, reserveCards, index, chosen, revealed) {
  const entry = state.stream[index];
  if (!entry || entry.kind !== 'quiz' || entry.answered) return state;
  const correct = chosen === entry.correctIndex;
  const stream = [...state.stream];
  stream[index] = { ...entry, answered: { chosen, correct } };
  let next = { ...state, stream };

  if (correct) {
    next.passedTypes = [...new Set([...next.passedTypes, entry.type])];
    next.pendingTypes = next.pendingTypes.filter((t) => t !== entry.type);
    return next;
  }

  next.pendingTypes = [...new Set([...next.pendingTypes, entry.type])];
  // Replace whatever was planned. The retry waits in `pendingTypes`; a
  // different type comes first unless the lesson offers only this one.
  const head = next.stream.slice(0, revealed);
  const tail = next.stream.slice(revealed).filter((e) => !isPlanned(e));
  next = { ...next, stream: [...head, ...tail] };

  const unrevealedCards = tail.filter((e) => e.kind === 'card').length;
  if (unrevealedCards === 0) {
    const refs = cardRefsBefore(next.stream, next.stream.length);
    const type = nextType(next, items, refs, next.stream.length) ?? entry.type;
    const retry = type === entry.type;
    return appendFor(next, items, reserveCards, type, {
      exclude: retry ? entry.ref : null,
      preferReserve: retry,
      followUp: retry,
    });
  }
  let position = revealed;
  let cards = 0;
  while (position < next.stream.length && cards < Math.min(FOLLOW_UP_GAP, unrevealedCards)) {
    if (next.stream[position].kind === 'card') cards += 1;
    position += 1;
  }
  position = toSetBoundary(next.stream, position);
  const refs = cardRefsBefore(next.stream, position);
  const type = nextType(next, items, refs, position) ?? entry.type;
  const retry = type === entry.type;
  const ref = retry
    ? pickRef(next, items, type, refs, { exclude: entry.ref }) ?? pickRef(next, items, type, refs)
    : pickRef(next, items, type, refs);
  const planned = ref && makeQuizEntry(next, items, type, ref, retry ? { followUp: true } : {});
  return planned ? insertAt(next, position, [planned]) : next;
}

/** Whether the lesson's completion conditions hold at `revealed`. */
export function isQuizComplete(state, items, revealed) {
  if (!state || !items) return false;
  const required = requiredTypes(items);
  let lastCard = -1;
  state.stream.forEach((e, i) => {
    if (e.kind === 'card' && !e.reserve) lastCard = i;
  });
  if (revealed <= lastCard) return false;
  // A lesson with nothing quizzable completes once its cards are read.
  if (required.length === 0) return true;
  if (state.pendingTypes.length > 0) return false;
  if (!required.every((t) => state.passedTypes.includes(t))) return false;
  return !state.stream.slice(0, revealed).some((e) => e.kind === 'quiz' && !e.answered);
}

/** Drop planned-but-unrevealed quizzes once the lesson is complete. */
export function finishQuiz(state, revealed) {
  const head = state.stream.slice(0, revealed);
  const tail = state.stream.slice(revealed).filter((e) => e.kind !== 'quiz');
  return { ...state, stream: [...head, ...tail], completed: true };
}
