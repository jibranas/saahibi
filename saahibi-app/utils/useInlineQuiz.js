import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePostHog } from 'posthog-react-native';

import { useProgress, useProgressActions } from '../components/ProgressContext';
import { useVocab } from '../components/VocabContext';
import {
  answerQuiz,
  createQuizState,
  finishQuiz,
  isQuizComplete,
  planQuiz,
  refreshQuestions,
  requiredTypes,
  restoreQuizState,
} from './inlineQuiz';
import { fetchLessonQuiz } from './quizApi';
import { fxCorrect, fxMiss, fxUnlock } from './quizFx';

const POLL_MS = 20000;
const MAX_POLLS = 12;

/** Most Vocab roots sent with a lesson fetch (newest first). */
const MAX_KNOWN_ROOTS = 300;

function compactRoot(root) {
  const compact = String(root ?? '').replace(/\s/g, '');
  return compact || null;
}

/** The learner's Vocab roots, most recently seen first. */
function vocabRoots(entries) {
  const sorted = Object.values(entries ?? {}).sort(
    (a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0)
  );
  const roots = [...new Set(sorted.map((e) => compactRoot(e.root)).filter(Boolean))];
  return roots.slice(0, MAX_KNOWN_ROOTS);
}

/**
 * Earlier-lesson words, made ready for this learner. A word is dropped when
 * its card was already seen or its lemma is already in Vocab (not a new
 * form), unless it is already part of this lesson. The rest gain `partner`,
 * the most recent Vocab word of the same root and a different lemma.
 */
function prepareEarlier(items, seen, vocab, stream) {
  const inStream = new Set((stream ?? []).map((e) => e.ref));
  const vocabEntries = Object.values(vocab ?? {}).sort(
    (a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0)
  );
  const vocabLemmas = new Set(vocabEntries.map((e) => e.lemma).filter(Boolean));
  const out = {};
  for (const [ref, item] of Object.entries(items)) {
    if (item.pool !== 'earlier') {
      out[ref] = item;
      continue;
    }
    const lemma = item.card?.lemma ?? null;
    const fresh = !seen?.[ref] && !(lemma && vocabLemmas.has(lemma));
    if (!fresh && !inStream.has(ref)) continue;
    const root = compactRoot(item.root);
    const match =
      root &&
      vocabEntries.find((e) => compactRoot(e.root) === root && e.lemma && e.lemma !== lemma);
    out[ref] = match
      ? { ...item, partner: { text: match.text, gloss: match.gloss ?? null, lemma: match.lemma } }
      : item;
  }
  return out;
}

/**
 * Drives one lesson's inline quiz: loads its items, keeps the card-and-quiz
 * stream in step with what the learner has revealed, records answers into
 * mastery and marks the lesson complete.
 *
 * `cards` / `reserveCards` are `[{ phraseRef, ... }]` from the lesson payload.
 * Returns `{ ready, stream, revealed, onProgress, answer, complete,
 * continueDisabled, initialIndex, initialRevealed, required, itemsError }`.
 */
export function useInlineQuiz({ ruleKey, cards, reserveCards }) {
  const posthog = usePostHog();
  const { progress } = useProgress();
  const { saveLessonQuiz, completeLesson, recordAnswer, markSeen, recordPosition } =
    useProgressActions();
  const saved = progress.lessons[ruleKey];
  const [items, setItems] = useState(null);
  const [itemsError, setItemsError] = useState(null);
  const [state, setState] = useState(null);
  const [revealed, setRevealed] = useState(0);
  const initialRef = useRef(null);
  const stateRef = useRef(null);
  stateRef.current = state;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const { entries: vocabEntries, loaded: vocabLoaded } = useVocab();
  const vocabRef = useRef(vocabEntries);
  vocabRef.current = vocabEntries;

  // Start (or restore) once the lesson's cards are known.
  useEffect(() => {
    if (state || cards.length === 0) return;
    const restored = restoreQuizState(saved?.quiz, cards, reserveCards, saved?.revealed ?? 1);
    if (restored) {
      initialRef.current = {
        index: saved?.index ?? 0,
        revealed: Math.min(saved?.revealed ?? 1, restored.stream.length),
      };
      setState(restored);
      setRevealed(initialRef.current.revealed);
    } else {
      initialRef.current = { index: 0, revealed: 1 };
      const fresh = createQuizState(cards);
      if (saved?.completedAt) fresh.completed = true;
      setState(fresh);
      setRevealed(1);
    }
    // `saved` is read once, at start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, state]);

  // Load items, polling while the server is still generating them. Waits for
  // Vocab so earlier-lesson words can be matched to roots the learner knows.
  useEffect(() => {
    if (!vocabLoaded) return undefined;
    let cancelled = false;
    let polls = 0;
    let timer = null;
    // Read once per lesson: finishing this lesson mid-way shouldn't refetch.
    const doneRules = Object.entries(progress.lessons)
      .filter(([key, entry]) => key !== ruleKey && entry?.completedAt)
      .map(([key]) => key);
    const roots = vocabRoots(vocabRef.current);
    const load = () => {
      fetchLessonQuiz(ruleKey, doneRules, roots)
        .then((data) => {
          if (cancelled) return;
          setItems(
            prepareEarlier(
              data.items ?? {},
              progressRef.current.seen,
              vocabRef.current,
              stateRef.current?.stream
            )
          );
          setItemsError(null);
          if (data.pending && polls < MAX_POLLS) {
            polls += 1;
            timer = setTimeout(load, POLL_MS);
          }
        })
        .catch((e) => {
          if (cancelled) return;
          setItemsError(e?.message ?? 'Quiz unavailable');
          if (polls < MAX_POLLS) {
            polls += 1;
            timer = setTimeout(load, POLL_MS);
          }
        });
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruleKey, vocabLoaded]);

  const commit = useCallback(
    (next) => {
      if (!next || next === stateRef.current) return;
      stateRef.current = next;
      setState(next);
      saveLessonQuiz(ruleKey, next);
    },
    [ruleKey, saveLessonQuiz]
  );

  // Plan ahead whenever the learner reveals more or new items arrive.
  useEffect(() => {
    if (!state || !items) return;
    commit(planQuiz(refreshQuestions(state, items), items, reserveCards, revealed));
  }, [state, items, reserveCards, revealed, commit]);

  // Remember which cards (and roots) the learner has seen.
  useEffect(() => {
    if (!state || !items) return;
    const entries = state.stream
      .slice(0, revealed)
      .filter((e) => e.kind === 'card')
      .map((e) => ({ phraseRef: e.ref, root: items[e.ref]?.root ?? null }));
    if (entries.length > 0) markSeen(entries);
  }, [state, items, revealed, markSeen]);

  const complete = Boolean(state?.completed) || Boolean(saved?.completedAt);

  // Completion.
  useEffect(() => {
    if (!state || !items || state.completed) return;
    if (!isQuizComplete(state, items, revealed)) return;
    const finished = finishQuiz(state, revealed);
    commit(finished);
    if (completeLesson(ruleKey)) {
      fxUnlock();
      const quizzes = finished.stream.filter((e) => e.kind === 'quiz');
      posthog?.capture('lesson_completed', {
        rule_key: ruleKey,
        quizzes: quizzes.length,
        misses: quizzes.filter((e) => e.answered && !e.answered.correct).length,
        reserve_cards: finished.stream.filter((e) => e.reserve).length,
        earlier_words: finished.stream.filter((e) => e.kind === 'card' && e.earlier).length,
      });
    }
  }, [state, items, revealed, commit, completeLesson, ruleKey, posthog]);

  const onProgress = useCallback(
    (p) => {
      setRevealed(p.revealed);
      recordPosition(ruleKey, p);
    },
    [ruleKey, recordPosition]
  );

  const answer = useCallback(
    (index, chosen) => {
      const current = stateRef.current;
      const entry = current?.stream[index];
      if (!entry || entry.kind !== 'quiz' || entry.answered || !items) return;
      const correct = chosen === entry.correctIndex;
      const item = items[entry.ref];
      if (correct) fxCorrect();
      else fxMiss();
      recordAnswer(
        {
          type: entry.type,
          item,
          rule: entry.rule,
          chosen: entry.options[chosen],
          correctText: entry.options[entry.correctIndex],
          word: entry.arabic,
        },
        correct
      );
      posthog?.capture('quiz_answered', {
        context: 'lesson',
        rule_key: ruleKey,
        type: entry.type,
        correct,
        follow_up: Boolean(entry.followUp),
        review: Boolean(entry.review),
        earlier_word: Boolean(entry.earlier),
        from_rule: entry.fromRule ?? null,
        dimension: entry.rule?.dimension ?? null,
      });
      commit(answerQuiz(current, items, reserveCards, index, chosen, revealed));
    },
    [items, reserveCards, revealed, recordAnswer, commit, posthog, ruleKey]
  );

  const stream = state?.stream ?? [];
  const lastRevealed = stream[revealed - 1];
  const continueDisabled = lastRevealed?.kind === 'quiz' && !lastRevealed.answered;
  const required = useMemo(() => (items ? requiredTypes(items) : []), [items]);

  return {
    ready: Boolean(state),
    stream,
    revealed,
    items,
    itemsError,
    required,
    pendingTypes: state?.pendingTypes ?? [],
    pendingReviews: state?.pendingReviews ?? [],
    onProgress,
    answer,
    complete,
    continueDisabled,
    initialIndex: initialRef.current?.index ?? 0,
    initialRevealed: initialRef.current?.revealed ?? 1,
  };
}
