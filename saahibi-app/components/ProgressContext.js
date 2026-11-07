import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  addSeen,
  applyAnswer,
  EMPTY_PROGRESS,
  loadProgress,
  pushRecentPractice,
  saveProgress,
} from '../utils/progress';

const SAVE_DELAY_MS = 400;

const ProgressContext = createContext(null);
const ProgressActionsContext = createContext(null);

/**
 * Owns lesson progress, inline-quiz state, mastery and the seen-card list
 * (see `utils/progress.js`). Every update goes through `update`, which keeps
 * a ref in step with state so actions never read a stale copy.
 */
export function ProgressProvider({ children }) {
  const [progress, setProgress] = useState(EMPTY_PROGRESS);
  const [loaded, setLoaded] = useState(false);
  const progressRef = useRef(EMPTY_PROGRESS);
  const saveTimerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    loadProgress().then((stored) => {
      if (cancelled) return;
      progressRef.current = stored;
      setProgress(stored);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      if (!saveTimerRef.current) return;
      clearTimeout(saveTimerRef.current);
      saveProgress(progressRef.current).catch(() => {});
    },
    []
  );

  const update = useCallback((fn) => {
    const current = progressRef.current;
    const next = fn(current);
    if (!next || next === current) return current;
    progressRef.current = next;
    setProgress(next);
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveProgress(progressRef.current).catch((e) => {
        console.warn('[progress] save failed:', e?.message || e);
      });
    }, SAVE_DELAY_MS);
    return next;
  }, []);

  const patchLesson = useCallback(
    (ruleKey, patch, { touchLast = true } = {}) =>
      update((current) => ({
        ...current,
        lastRuleKey: touchLast ? ruleKey : current.lastRuleKey,
        lessons: {
          ...current.lessons,
          [ruleKey]: { ...current.lessons[ruleKey], ...patch, updatedAt: Date.now() },
        },
      })),
    [update]
  );

  const recordPosition = useCallback(
    (ruleKey, { index, revealed, total }) => {
      const prev = progressRef.current.lessons[ruleKey];
      if (
        progressRef.current.lastRuleKey === ruleKey &&
        prev?.index === index &&
        prev?.revealed === revealed &&
        prev?.total === total
      ) {
        return;
      }
      patchLesson(ruleKey, { index, revealed, total });
    },
    [patchLesson]
  );

  const saveLessonQuiz = useCallback(
    (ruleKey, quiz) => patchLesson(ruleKey, { quiz }),
    [patchLesson]
  );

  /** Marks a lesson complete. Returns true the first time only. */
  const completeLesson = useCallback(
    (ruleKey, { touchLast = true } = {}) => {
      if (progressRef.current.lessons[ruleKey]?.completedAt) return false;
      patchLesson(ruleKey, { completedAt: Date.now() }, { touchLast });
      return true;
    },
    [patchLesson]
  );

  /** `question`: `{ type, item, rule?, chosen }`. */
  const recordAnswer = useCallback(
    (question, correct) =>
      update((current) => ({
        ...current,
        mastery: applyAnswer(current.mastery, question, correct),
      })),
    [update]
  );

  /** `entries`: `[{ phraseRef, root }]`. */
  const markSeen = useCallback(
    (entries) =>
      update((current) => {
        const seen = addSeen(current.seen, entries);
        return seen === current.seen ? current : { ...current, seen };
      }),
    [update]
  );

  const finishPractice = useCallback(
    (itemIds) =>
      update((current) => ({
        ...current,
        practice: pushRecentPractice(current.practice, itemIds),
      })),
    [update]
  );

  const getProgress = useCallback(() => progressRef.current, []);

  const actions = useMemo(
    () => ({
      recordPosition,
      saveLessonQuiz,
      completeLesson,
      recordAnswer,
      markSeen,
      finishPractice,
      getProgress,
    }),
    [recordPosition, saveLessonQuiz, completeLesson, recordAnswer, markSeen, finishPractice, getProgress]
  );

  const state = useMemo(() => ({ progress, loaded }), [progress, loaded]);

  return (
    <ProgressActionsContext.Provider value={actions}>
      <ProgressContext.Provider value={state}>{children}</ProgressContext.Provider>
    </ProgressActionsContext.Provider>
  );
}

export function useProgress() {
  const ctx = useContext(ProgressContext);
  if (!ctx) throw new Error('useProgress must be used inside ProgressProvider');
  return ctx;
}

/** Stable callbacks only. */
export function useProgressActions() {
  const ctx = useContext(ProgressActionsContext);
  if (!ctx) throw new Error('useProgressActions must be used inside ProgressProvider');
  return ctx;
}
