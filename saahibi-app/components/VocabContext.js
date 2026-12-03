import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AccessibilityInfo } from 'react-native';
import { usePostHog } from 'posthog-react-native';

import { loadVocab, mergeCardWords, saveVocab } from '../utils/vocab';
import { loadVocabIntroSeen, saveVocabIntroSeen } from '../utils/vocabIntro';

const SAVE_DELAY_MS = 500;
// Lets the landing bounce and "+1" play before the callout covers them.
const INTRO_DELAY_MS = 250;
const FLIGHT_STAGGER_MS = 120;

const VocabContext = createContext(null);
const VocabActionsContext = createContext(null);

let flightSeq = 0;

/**
 * Owns the learner's collected words. Cards report what they show through
 * `recordCard`; words seen for the first time are handed to the fly layer,
 * which animates them into whichever Vocab button is registered as the target.
 */
export function VocabProvider({ children }) {
  const posthog = usePostHog();
  const [entries, setEntries] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [sessionKeys, setSessionKeys] = useState(() => new Set());
  const [flights, setFlights] = useState([]);
  // Words recorded but not yet landed, so counts tick up on arrival.
  const [pending, setPending] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  // `{ anchor: { x, y, width, height } }` while the first-word callout shows.
  const [intro, setIntro] = useState(null);
  const entriesRef = useRef(null);
  const saveTimerRef = useRef(null);
  const targetRef = useRef(null);
  const pendingRef = useRef(0);
  // null until loaded, so the callout never fires before we know.
  const introSeenRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadVocab(), loadVocabIntroSeen()]).then(
      ([stored, introSeen]) => {
        if (cancelled) return;
        entriesRef.current = stored;
        introSeenRef.current = introSeen;
        setEntries(stored);
        setLoaded(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!cancelled) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => setReduceMotion(Boolean(enabled))
    );
    return () => {
      cancelled = true;
      sub?.remove?.();
    };
  }, []);

  useEffect(
    () => () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (entriesRef.current) saveVocab(entriesRef.current).catch(() => {});
    },
    []
  );

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveVocab(entriesRef.current ?? {}).catch((e) => {
        console.warn('[vocab] save failed:', e?.message || e);
      });
    }, SAVE_DELAY_MS);
  }, []);

  /**
   * `words`: `[{ text, grammar, gloss, surahId, ayahNo, wordNo }]`.
   * Returns `{ added, previous }`: the entries that were new to the learner,
   * and the whole vocab as it was before this card.
   */
  const recordCard = useCallback(
    (words, { ruleKey } = {}) => {
      if (!entriesRef.current || !Array.isArray(words) || words.length === 0) {
        return { added: [], previous: entriesRef.current };
      }
      const previous = entriesRef.current;
      const { entries: next, added } = mergeCardWords(
        previous,
        words,
        { ruleKey }
      );
      entriesRef.current = next;
      setEntries(next);
      scheduleSave();

      if (added.length > 0) {
        pendingRef.current += added.length;
        setPending(pendingRef.current);
        setSessionKeys((current) => {
          const updated = new Set(current);
          for (const entry of added) updated.add(entry.key);
          return updated;
        });
        posthog?.capture('vocab_words_added', {
          count: added.length,
          rule_key: ruleKey ?? null,
          total: Object.keys(next).length,
        });
      }
      return { added, previous };
    },
    [scheduleSave, posthog]
  );

  /** The Vocab button currently on screen: `{ ref, onLand }`. */
  const registerTarget = useCallback((target) => {
    targetRef.current = target;
    return () => {
      if (targetRef.current === target) targetRef.current = null;
    };
  }, []);

  const showIntroIfFirst = useCallback(() => {
    if (introSeenRef.current !== false) return;
    introSeenRef.current = true;
    setTimeout(() => {
      const node = targetRef.current?.ref?.current;
      if (!node) {
        // Button gone (left the lesson); try again on the next landing.
        introSeenRef.current = false;
        return;
      }
      node.measureInWindow((x, y, width, height) => {
        if (!width && !height) {
          introSeenRef.current = false;
          return;
        }
        setIntro({ anchor: { x, y, width, height } });
      });
    }, INTRO_DELAY_MS);
  }, []);

  const land = useCallback(
    (n) => {
      pendingRef.current = Math.max(0, pendingRef.current - n);
      setPending(pendingRef.current);
      targetRef.current?.onLand?.(n);
      if (pendingRef.current === 0) showIntroIfFirst();
    },
    [showIntroIfFirst]
  );

  const dismissIntro = useCallback(() => {
    setIntro(null);
    introSeenRef.current = true;
    saveVocabIntroSeen().catch((e) => {
      console.warn('[vocab-intro] save failed:', e?.message || e);
    });
  }, []);

  /**
   * Fly each new entry from `from` (a window rect) into the registered
   * target. With no target on screen, or with reduce motion on, the target
   * just gets its landing pulse.
   */
  const flyWords = useCallback(
    (added, from) => {
      if (!added?.length) return;
      const target = targetRef.current;
      if (reduceMotion || !from || !target?.ref?.current) {
        land(added.length);
        return;
      }

      target.ref.current.measureInWindow((x, y, width, height) => {
        if (!width && !height) {
          land(added.length);
          return;
        }
        const to = { x: x + width / 2, y: y + height / 2 };
        const spread = Math.min(from.width / 3, 60);
        const launched = added.map((entry, i) => {
          const offset =
            added.length > 1
              ? (i / (added.length - 1) - 0.5) * 2 * spread
              : 0;
          return {
            id: `flight-${++flightSeq}`,
            entry,
            from: {
              x: from.x + from.width / 2 - offset,
              y: from.y + from.height / 2,
            },
            to,
            delay: i * FLIGHT_STAGGER_MS,
          };
        });
        setFlights((current) => [...current, ...launched]);
      });
    },
    [reduceMotion, land]
  );

  const landFlight = useCallback(
    (id) => {
      setFlights((current) => current.filter((f) => f.id !== id));
      land(1);
    },
    [land]
  );

  const actions = useMemo(
    () => ({ recordCard, registerTarget, flyWords, landFlight, dismissIntro }),
    [recordCard, registerTarget, flyWords, landFlight, dismissIntro]
  );

  const state = useMemo(
    () => ({
      entries,
      loaded,
      count: Object.keys(entries).length,
      landedCount: Math.max(0, Object.keys(entries).length - pending),
      pending,
      sessionKeys,
      flights,
      intro,
      reduceMotion,
    }),
    [entries, loaded, flights, sessionKeys, pending, intro, reduceMotion]
  );

  return (
    <VocabActionsContext.Provider value={actions}>
      <VocabContext.Provider value={state}>{children}</VocabContext.Provider>
    </VocabActionsContext.Provider>
  );
}

export function useVocab() {
  const ctx = useContext(VocabContext);
  if (!ctx) throw new Error('useVocab must be used inside VocabProvider');
  return ctx;
}

/** Stable callbacks only, so cards don't re-render as words are collected. */
export function useVocabActions() {
  const ctx = useContext(VocabActionsContext);
  if (!ctx) throw new Error('useVocabActions must be used inside VocabProvider');
  return ctx;
}
