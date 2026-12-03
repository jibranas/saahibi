import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePostHog } from 'posthog-react-native';

import { useProgress, useProgressActions } from '../components/ProgressContext';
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

  // Start (or restore) once the lesson's cards are known.
  useEffect(() => {
    if (state || cards.length === 0) return;
    const restored = restoreQuizState(
      saved?.quiz,
      cards,
      reserveCards,
      saved?.revealed ?? 1,
      saved?.index ?? 0
    );
    if (restored) {
      initialRef.current = { index: restored.index, revealed: restored.revealed };
      // The restored position is saved on mount, so the stream it counts
      // against must be saved too.
      if (restored.state.stream.length !== saved.quiz.stream.length) {
        saveLessonQuiz(ruleKey, restored.state);
      }
      setState(restored.state);
      setRevealed(restored.revealed);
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

  // Load items, polling while the server is still generating them.
  useEffect(() => {
    let cancelled = false;
    let polls = 0;
    let timer = null;
    const load = () => {
      fetchLessonQuiz(ruleKey)
        .then((data) => {
          if (cancelled) return;
          setItems(data.items ?? {});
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
  }, [ruleKey]);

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
          lessonKey: ruleKey,
        },
        correct
      );
      posthog?.capture('quiz_answered', {
        context: 'lesson',
        rule_key: ruleKey,
        type: entry.type,
        correct,
        follow_up: Boolean(entry.followUp),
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
    onProgress,
    answer,
    complete,
    continueDisabled,
    initialIndex: initialRef.current?.index ?? 0,
    initialRevealed: initialRef.current?.revealed ?? 1,
  };
}
