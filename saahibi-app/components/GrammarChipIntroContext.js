import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePostHog } from 'posthog-react-native';

import {
  loadSeenChipLabels,
  saveSeenChipLabels,
} from '../utils/grammarChipIntro';
import { useVocab } from './VocabContext';

// Longer than VocabContext's INTRO_DELAY_MS, so a vocab callout that is about
// to open after the last landing always wins and this one waits its turn.
const SETTLE_MS = 400;

export const TOTAL_CHIPS = 4;

const ChipIntroContext = createContext(null);
const ChipIntroActionsContext = createContext(null);

/**
 * Introduces the grammatical-details chips: once as a whole the first time
 * any chip is on screen, then each chip on its own the first time it shows
 * up after that. Waits for the vocab flights and callout to finish so the
 * two spotlights never overlap, and for any overlay the app reports through
 * `setChipIntroBlocked` to close.
 */
export function GrammarChipIntroProvider({ children }) {
  const posthog = usePostHog();
  const { flights, pending, intro: vocabIntro } = useVocab();
  // `{ variant: 'intro' | 'new', labels, anchor, collected }` while showing.
  const [intro, setIntro] = useState(null);
  // null until loaded, so nothing fires before we know what was seen.
  const seenRef = useRef(null);
  // Every grid currently asking, newest last, so closing an overlay falls
  // back to the card underneath it.
  const candidatesRef = useRef([]);
  const introRef = useRef(null);
  const timerRef = useRef(null);
  // Keys of whatever covers the screen right now (sheets, pickers, modals,
  // card-level explainers). Nothing opens while any are present.
  const blockedRef = useRef(new Set());
  const vocabBusy = flights.length > 0 || pending > 0 || Boolean(vocabIntro);
  const vocabBusyRef = useRef(vocabBusy);
  vocabBusyRef.current = vocabBusy;

  const tryShow = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const seen = seenRef.current;
    const latest = () => candidatesRef.current[candidatesRef.current.length - 1];
    const candidate = latest();
    const busy = () =>
      introRef.current || vocabBusyRef.current || blockedRef.current.size > 0;
    if (!seen || !candidate || busy()) return;
    if (!candidate.labels.some((l) => !seen.has(l))) return;

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const req = latest();
      if (!req || busy()) return;
      const unseen = req.labels.filter((l) => !seen.has(l));
      if (unseen.length === 0) return;

      const first = seen.size === 0;
      const labels = first ? req.labels : [unseen[0]];
      const node = first
        ? req.wrapRef.current
        : req.chipRefs.current?.[unseen[0]];
      // Card scrolled away or unmounted: retry on the next request.
      if (!node) return;
      node.measureInWindow((x, y, width, height) => {
        if ((!width && !height) || busy()) return;
        const next = {
          variant: first ? 'intro' : 'new',
          labels,
          anchor: { x, y, width, height },
          collected: Math.min(seen.size + labels.length, TOTAL_CHIPS),
        };
        introRef.current = next;
        setIntro(next);
        posthog?.capture('grammar_chip_intro_shown', {
          variant: next.variant,
          labels,
        });
      });
    }, SETTLE_MS);
  }, [posthog]);

  useEffect(() => {
    let cancelled = false;
    loadSeenChipLabels().then((labels) => {
      if (cancelled) return;
      seenRef.current = new Set(labels);
      tryShow();
    });
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [tryShow]);

  useEffect(() => {
    if (!vocabBusy) tryShow();
  }, [vocabBusy, tryShow]);

  /**
   * Called by an on-screen chips grid. `chipRefs.current` maps chip label to
   * its view. Returns a cleanup for when the grid leaves the screen.
   */
  const requestChipIntro = useCallback(
    (request) => {
      candidatesRef.current = [...candidatesRef.current, request];
      tryShow();
      return () => {
        candidatesRef.current = candidatesRef.current.filter(
          (r) => r !== request
        );
      };
    },
    [tryShow]
  );

  /**
   * While blocked nothing new opens, and a callout already up is hidden
   * without being marked seen so it comes back once the screen is clear.
   * `key` identifies the blocker, so independent overlays don't clear each
   * other's block.
   */
  const setChipIntroBlocked = useCallback(
    (key, blocked) => {
      const blockers = blockedRef.current;
      if (blockers.has(key) === blocked) return;
      if (blocked) blockers.add(key);
      else blockers.delete(key);
      if (!blocked) {
        if (blockers.size === 0) tryShow();
        return;
      }
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      if (introRef.current) {
        introRef.current = null;
        setIntro(null);
      }
    },
    [tryShow]
  );

  const dismissChipIntro = useCallback(() => {
    const current = introRef.current;
    if (!current) return;
    introRef.current = null;
    setIntro(null);
    const seen = seenRef.current ?? new Set();
    for (const label of current.labels) seen.add(label);
    seenRef.current = seen;
    saveSeenChipLabels([...seen]).catch((e) => {
      console.warn('[chip-intro] save failed:', e?.message || e);
    });
    // Another unseen chip on the same card gets its own turn.
    tryShow();
  }, [tryShow]);

  const actions = useMemo(
    () => ({ requestChipIntro, dismissChipIntro, setChipIntroBlocked }),
    [requestChipIntro, dismissChipIntro, setChipIntroBlocked]
  );

  return (
    <ChipIntroActionsContext.Provider value={actions}>
      <ChipIntroContext.Provider value={intro}>
        {children}
      </ChipIntroContext.Provider>
    </ChipIntroActionsContext.Provider>
  );
}

/** The callout currently showing, or null. */
export function useChipIntro() {
  return useContext(ChipIntroContext);
}

/** Null outside the provider, so chips still render in isolation. */
export function useChipIntroActions() {
  return useContext(ChipIntroActionsContext);
}
