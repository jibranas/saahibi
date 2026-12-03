import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getChapterForRule, isVocabUnlocked } from '../data/chapters';
import { COLORS, FONTS, RADII, TEXT } from '../theme';
import Tap from './Tap';
import { fetchRootMeaning } from '../utils/rootMeaning';
import { fetchWordGrammar, wordGrammarKey } from '../utils/wordGrammar';
import { grammarChips, roleFromPartOfSpeech } from '../utils/grammar';
import { registerExampleCardBack } from '../utils/exampleCardBack';
import { fetchPhraseOccurrences, PAGE_SIZE } from '../utils/phraseOccurrences';
import { playWordAudioSequence } from '../utils/wordAudio';
import { loadFormUnlockIntroSeen, saveFormUnlockIntroSeen } from '../utils/vocabIntro';
import ArabicWord from './ArabicWord';
import FormUnlockedBanner from './FormUnlockedBanner';
import { useChipIntroActions } from './GrammarChipIntroContext';
import GrammarChips from './GrammarChips';
import MeaningBars from './MeaningBars';
import OccurrencesBack from './OccurrencesBack';
import { OpenBookIcon } from './VocabButton';
import { useVocab, useVocabActions } from './VocabContext';
import {
  formId,
  formMeaning,
  learnedFormsOf,
  matchForm,
  newlyUnlockedForms,
  rootKey,
} from '../utils/vocab';

/** The corpus root a root-meaning payload was looked up by. */
function payloadRootKey(entry) {
  return rootKey(entry?.root ?? entry?.letters);
}

const FLIP_DURATION_MS = 280;
// scrollTo has no completion callback; roughly how long an animated one takes.
const SCROLL_SETTLE_MS = 300;
// Lets the reveal scroll settle and the learner read the word before it flies.
const VOCAB_FLY_DELAY_MS = 250;
// Match VocabFlyLayer / VocabContext so the badge appears as words land.
const VOCAB_FLIGHT_MS = 520;
const VOCAB_STAGGER_MS = 120;

function pickTranslationText(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.en) return value.en;
  const first = Object.values(value).find((v) => v != null && v !== '');
  return first ?? null;
}

/** Phrase translation from an object (whole phrase) or array (per word). */
function pickPhraseTranslation(translations) {
  if (Array.isArray(translations)) {
    const parts = translations
      .map((t) => pickTranslationText(t))
      .filter(Boolean);
    return parts.length > 0 ? parts.join(' ') : null;
  }
  return pickTranslationText(translations);
}

const MIN_TEXT_SCALE = 0.78;
function sameHeight(prev, height) {
  return Math.abs(prev - height) < 1 ? prev : height;
}

function SpeakerButton({ onPress }) {
  return (
    <Tap
      onPress={onPress}
      hitSlop={10}
      accessibilityLabel="Play audio"
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.speakerButton,
        pressed && styles.speakerButtonPressed,
      ]}
    >
      <Text style={styles.speakerGlyph}>▶</Text>
    </Tap>
  );
}

const MEANING_COLUMN_LIMIT = 4;
// Senses shown per word on a multi-word card, which has a block per word.
const WORD_BLOCK_SENSE_LIMIT = 3;

/**
 * A single word's senses, one per row. Past MEANING_COLUMN_LIMIT senses the
 * list flows into two columns.
 */
function MeaningList({ meanings, scale = 1 }) {
  const twoColumns = meanings.length > MEANING_COLUMN_LIMIT;
  const columns = twoColumns
    ? [
        meanings.slice(0, Math.ceil(meanings.length / 2)),
        meanings.slice(Math.ceil(meanings.length / 2)),
      ]
    : [meanings];
  const size = twoColumns
    ? { fontSize: 15, lineHeight: 20 }
    : { fontSize: 17, lineHeight: 23 };
  const rowText = {
    fontSize: size.fontSize * scale,
    lineHeight: Math.round(size.lineHeight * scale),
  };
  const dotOffset = { marginTop: Math.round((rowText.lineHeight - 5) / 2) };

  return (
    <View style={[styles.meaningList, twoColumns && styles.meaningListWide]}>
      {columns.map((column, c) => (
        <View
          key={c}
          style={[styles.meaningColumn, twoColumns && styles.meaningColumnHalf]}
        >
          {column.map((meaning, i) => (
            <View key={`${meaning}-${i}`} style={styles.meaningRow}>
              <View style={[styles.meaningDot, dotOffset]} />
              <Text style={[styles.meaningText, rowText]}>{meaning}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function WordGrammarBlock({
  word,
  meaning,
  isOnly,
  chapterKey,
  ruleKey,
  onSubtleCard = false,
  active = false,
}) {
  const [expanded, setExpanded] = useState(isOnly);
  const grammar = word.grammar;
  const role =
    word.role ??
    (grammar
      ? roleFromPartOfSpeech(grammar.partOfSpeech, { ruleKey })
      : null);
  const hasChips = grammarChips(grammar, { chapterKey }).length > 0;

  // A single noun renders its chips inline without the collapsible shell.
  if (isOnly) {
    return hasChips ? (
      <View style={styles.singleGrammar}>
        <GrammarChips
          grammar={grammar}
          chapterKey={chapterKey}
          onSubtleCard={onSubtleCard}
          announce={active}
        />
      </View>
    ) : null;
  }

  if (!grammar && !role && !meaning) return null;

  return (
    <Pressable
      onPress={hasChips ? () => setExpanded((e) => !e) : undefined}
      style={styles.wordBlock}
      accessibilityRole={hasChips ? 'button' : undefined}
    >
      <View style={styles.wordBlockHeader}>
        <View style={styles.wordBlockTitle}>
          <ArabicWord
            text={word.text}
            root={grammar?.root}
            partOfSpeech={grammar?.partOfSpeech}
            fontSize={20}
          />
          {role ? <Text style={styles.wordRole}>{role}</Text> : null}
        </View>
        {hasChips ? (
          <Text style={styles.wordBlockToggle}>{expanded ? '−' : '+'}</Text>
        ) : null}
      </View>
      {meaning ? (
        <Text style={styles.wordMeaning}>{meaning}</Text>
      ) : null}
      {expanded && hasChips ? (
        <View style={styles.wordBlockBody}>
          <GrammarChips
            grammar={grammar}
            chapterKey={chapterKey}
            showHeading={false}
            onSubtleCard={onSubtleCard}
            announce={active}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

function MeaningCloud({
  forms,
  cloud,
  learnedForms,
  currentForms,
  unlockedForms,
  peelReady,
  unlockedRef,
}) {
  return (
    <View style={styles.cloudPanel}>
      <MeaningBars
        forms={forms}
        cloud={cloud}
        learnedForms={learnedForms}
        currentForms={currentForms}
        unlockedForms={unlockedForms}
        peelReady={peelReady}
        unlockedRef={unlockedRef}
      />
    </View>
  );
}

/**
 * `revealReady`: the back face has finished flipping in. Only then is the
 * first just-unlocked form scrolled into view and its tape allowed to peel.
 */
function CardBack({
  roots,
  currentForms,
  unlockedForms,
  revealReady,
  loading,
  onFlipBack,
}) {
  const { entries } = useVocab();
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const scrollYRef = useRef(0);
  const unlockedNodeRef = useRef(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [peelReady, setPeelReady] = useState(false);
  const hasUnlocked = Boolean(unlockedForms?.size);

  const registerUnlocked = useCallback((node) => {
    if (node && !unlockedNodeRef.current) unlockedNodeRef.current = node;
  }, []);

  useEffect(() => {
    if (hasUnlocked) return;
    unlockedNodeRef.current = null;
    setPeelReady(false);
  }, [hasUnlocked]);

  useEffect(() => {
    if (!revealReady || !hasUnlocked || loading || peelReady) return undefined;
    const node = unlockedNodeRef.current;
    const content = contentRef.current;
    if (!node || !content || viewportHeight <= 0) {
      setPeelReady(true);
      return undefined;
    }
    let timer = null;
    node.measureLayout(
      content,
      (_x, y, _width, height) => {
        const scrollY = scrollYRef.current;
        if (y >= scrollY && y + height <= scrollY + viewportHeight) {
          setPeelReady(true);
          return;
        }
        scrollRef.current?.scrollTo({
          y: Math.max(0, y - (viewportHeight - height) / 2),
          animated: true,
        });
        timer = setTimeout(() => setPeelReady(true), SCROLL_SETTLE_MS);
      },
      () => setPeelReady(true)
    );
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [revealReady, hasUnlocked, loading, peelReady, viewportHeight]);
  const learnedByRoot = useMemo(() => {
    const map = new Map();
    if (roots.length === 0) return map;
    const all = Object.values(entries ?? {});
    for (const root of roots) {
      const key = payloadRootKey(root);
      if (!key || map.has(key)) continue;
      map.set(
        key,
        learnedFormsOf(
          all.filter((e) => e.root && rootKey(e.root) === key),
          root
        )
      );
    }
    return map;
  }, [roots, entries]);

  return (
    <View style={styles.backInner}>
      <View style={styles.backHeader}>
        <View style={styles.backBadge}>
          <Text style={styles.backBadgeText}>Root meaning</Text>
        </View>
        <Tap
          onPress={onFlipBack}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Flip back"
          style={({ pressed }) => [
            styles.backDoneButton,
            pressed && styles.backDoneButtonPressed,
          ]}
        >
          <Text style={styles.backDoneButtonText}>Done ↺</Text>
        </Tap>
      </View>

      {loading ? (
        <View style={styles.backLoading}>
          <ActivityIndicator size="small" color={COLORS.onRoot} />
          <Text style={styles.backLoadingText}>Loading…</Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={styles.backScroll}
          contentContainerStyle={styles.backScrollContent}
          showsVerticalScrollIndicator
          nestedScrollEnabled
          scrollEventThrottle={32}
          onScroll={(e) => {
            scrollYRef.current = e.nativeEvent.contentOffset.y;
          }}
          onLayout={(e) => setViewportHeight(e.nativeEvent.layout.height)}
        >
          <View ref={contentRef} collapsable={false}>
            {roots.length > 0 ? (
              roots.map((entry, i) => (
                <View key={`${entry.letters}-${i}`} style={styles.backRootBlock}>
                  <Text style={styles.rootLetters}>
                    {[...String(entry.letters ?? '').replace(/\s/g, '')].join(' ')}
                  </Text>
                  {entry.transliteration ? (
                    <Text style={styles.rootTransliteration}>
                      {entry.transliteration}
                    </Text>
                  ) : null}
                  {entry.forms?.length > 0 || entry.cloud?.length > 0 ? (
                    <MeaningCloud
                      forms={entry.forms}
                      cloud={entry.cloud}
                      learnedForms={learnedByRoot.get(payloadRootKey(entry))}
                      currentForms={currentForms}
                      unlockedForms={unlockedForms}
                      peelReady={peelReady}
                      unlockedRef={registerUnlocked}
                    />
                  ) : null}
                </View>
              ))
            ) : (
              <Text style={styles.backEmpty}>
                No root meaning available for this example.
              </Text>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

/**
 * The lesson example card.
 *
 * Front: the Arabic phrase (root letters colored), audio button, translation,
 * and a grammatical-details section — inline chips for a single noun, or
 * per-word expandable blocks when the example has several words. The card
 * stands for a *phrase* rather than one location, so no ayah reference is
 * shown here; every place it occurs lives on the occurrences face.
 *
 * Back (flip), either:
 *  - the root letters and meanings of every word with a root, or
 *  - every ayah containing the phrase, with recitation
 *
 * `words`: ordered `[{ wordNo, text?, role?, grammar? }]`. Grammar not
 * supplied is fetched in batch from `/api/word-grammar`.
 */
export default function ExampleCard({
  surahId,
  ayahNo,
  words: wordsProp,
  translations,
  autoPlay = false,
  title,
  occurrenceCount,
  phraseRef,
  chapterKey: chapterKeyProp,
  ruleKey,
  noQuranExample = false,
  disableAudio = false,
  active = true,
  collectVocab = true,
  showRootMeaning = true,
  footer = null,
}) {
  const chapterKey =
    chapterKeyProp ?? getChapterForRule(ruleKey)?.key ?? null;
  const [fetchedGrammar, setFetchedGrammar] = useState(null);
  const [fitSlot, setFitSlot] = useState(0);
  const [fitBody, setFitBody] = useState(0);
  const [fitFooter, setFitFooter] = useState(0);
  const [textScale, setTextScale] = useState(1);

  useEffect(() => {
    if (noQuranExample) {
      setFetchedGrammar(new Map());
      return undefined;
    }
    let cancelled = false;
    const missing = (wordsProp ?? []).filter(
      (w) => !w.grammar && w.wordNo != null
    );
    if (missing.length === 0) {
      setFetchedGrammar(new Map());
      return undefined;
    }
    const refs = missing.map((w) => ({ surahId, ayahNo, wordNo: w.wordNo }));
    fetchWordGrammar(refs).then((map) => {
      if (!cancelled) setFetchedGrammar(map);
    });
    return () => {
      cancelled = true;
    };
  }, [surahId, ayahNo, wordsProp, noQuranExample]);

  const words = useMemo(() => {
    return (wordsProp ?? []).map((w) => {
      if (w.grammar || noQuranExample) {
        return { ...w, text: w.text ?? '…', grammar: w.grammar ?? null };
      }
      const fetched = fetchedGrammar?.get(
        wordGrammarKey({ surahId, ayahNo, wordNo: w.wordNo })
      );
      return {
        ...w,
        text: w.text ?? fetched?.text ?? '…',
        grammar: fetched ?? null,
      };
    });
  }, [wordsProp, fetchedGrammar, surahId, ayahNo, noQuranExample]);

  const audioRefs = useMemo(
    () =>
      noQuranExample || disableAudio
        ? []
        : words
            .filter((w) => w.wordNo != null)
            .map((w) => ({ surahId, ayahNo, wordNo: w.wordNo })),
    [words, surahId, ayahNo, noQuranExample, disableAudio]
  );

  const autoPlayedRef = useRef(false);
  useEffect(() => {
    if (!autoPlay || !active || autoPlayedRef.current || audioRefs.length === 0) {
      return;
    }
    autoPlayedRef.current = true;
    playWordAudioSequence(audioRefs);
  }, [autoPlay, active, audioRefs]);

  const onPressSpeaker = useCallback(() => {
    if (audioRefs.length > 0) playWordAudioSequence(audioRefs);
  }, [audioRefs]);

  // ----- vocab -----
  const { recordCard, flyWords } = useVocabActions();
  const phraseViewRef = useRef(null);
  const recordedRef = useRef(false);
  const grammarReady = noQuranExample || fetchedGrammar !== null;
  const collectsVocab = collectVocab && isVocabUnlocked(chapterKey);
  const [inVocab, setInVocab] = useState(false);
  // `{ previous, landsAt }` once this card's words are recorded.
  const [recorded, setRecorded] = useState(null);
  const inVocabAnim = useRef(new Animated.Value(0)).current;
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    []
  );
  const showInVocab = useCallback(() => {
    if (!mountedRef.current) return;
    setInVocab(true);
    Animated.spring(inVocabAnim, {
      toValue: 1,
      friction: 6,
      tension: 90,
      useNativeDriver: true,
    }).start();
  }, [inVocabAnim]);

  useEffect(() => {
    if (
      !active ||
      !collectsVocab ||
      noQuranExample ||
      !grammarReady ||
      recordedRef.current
    ) {
      return undefined;
    }
    recordedRef.current = true;

    const { added, previous } = recordCard(
      words.map((w, i) => ({
        text: w.text,
        grammar: w.grammar,
        gloss: pickTranslationText(
          Array.isArray(translations)
            ? translations[i]
            : words.length === 1
              ? translations
              : null
        ),
        surahId,
        ayahNo,
        wordNo: w.wordNo,
      })),
      { ruleKey }
    );
    const landsIn =
      added.length === 0
        ? 0
        : VOCAB_FLY_DELAY_MS + VOCAB_FLIGHT_MS + (added.length - 1) * VOCAB_STAGGER_MS;
    setRecorded({ previous, landsAt: Date.now() + landsIn });
    if (added.length === 0) {
      showInVocab();
      return undefined;
    }
    setTimeout(showInVocab, landsIn);

    // Not cancelled on cleanup: once words are recorded their flight should
    // still land even if the card scrolls away first.
    setTimeout(() => {
      const node = phraseViewRef.current;
      if (!node) {
        flyWords(added, null);
        return;
      }
      node.measureInWindow((x, y, width, height) => {
        flyWords(added, width || height ? { x, y, width, height } : null);
      });
    }, VOCAB_FLY_DELAY_MS);
    return undefined;
  }, [
    active,
    collectsVocab,
    noQuranExample,
    grammarReady,
    words,
    translations,
    surahId,
    ayahNo,
    ruleKey,
    recordCard,
    flyWords,
    showInVocab,
  ]);

  // ----- flip state -----
  // One flip animation serves both back faces; `backMode` decides which one
  // is rendered on the reverse side.
  const [flipped, setFlipped] = useState(false);
  // 'back' from the moment a flip to root meaning or the Quran face is
  // requested until the return animation settles. Swipe and hardware back
  // use this, so they are caught during the flip and not only once it ends.
  const [face, setFace] = useState('front');
  // While true, faces keep a native rotateY transform. Android cannot scroll
  // (or reliably receive touches) inside a view that still has that transform,
  // so we drop it once the flip animation settles.
  const [flipAnimating, setFlipAnimating] = useState(false);
  const [backMode, setBackMode] = useState('roots');
  const flipAnim = useRef(new Animated.Value(0)).current;

  // ----- root meanings -----
  // Fetched up front: the front matches each word to its root's form.
  const uniqueRoots = useMemo(
    () => [
      ...new Set(
        words
          .flatMap((w) => [w.grammar?.root, w.grammar?.phrase?.root])
          .filter((r) => r && String(r).trim() !== '')
      ),
    ],
    [words]
  );
  const rootsAvailable = uniqueRoots.length > 0;
  const rootsKey = uniqueRoots.join('|');
  const [rootData, setRootData] = useState(null);

  useEffect(() => {
    if (!grammarReady || !rootsKey) return undefined;
    let cancelled = false;
    Promise.all(
      rootsKey
        .split('|')
        .map((root) => fetchRootMeaning({ root }).then((data) => [root, data]))
    ).then((pairs) => {
      if (!cancelled) setRootData(new Map(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, [grammarReady, rootsKey]);

  const roots = useMemo(
    () => (rootData ? [...rootData.values()].filter(Boolean) : []),
    [rootData]
  );
  const loadingRoots = rootsAvailable && rootData === null;

  const wordForms = useMemo(
    () =>
      words.map((w) =>
        matchForm(w, rootData?.get(w.grammar?.phrase?.root ?? w.grammar?.root))
      ),
    [words, rootData]
  );
  const wordMeanings = useMemo(
    () =>
      wordForms.map((form) => {
        const meaning = formMeaning(
          form && { ...form, meanings: form.meanings?.slice(0, WORD_BLOCK_SENSE_LIMIT) }
        );
        return meaning ? { form, meaning } : null;
      }),
    [wordForms]
  );
  const currentForms = useMemo(
    () => new Set(wordForms.map(formId).filter(Boolean)),
    [wordForms]
  );

  const animateFlip = useCallback(
    (toBack) => {
      setFlipAnimating(true);
      if (toBack) setFace('back');
      Animated.timing(flipAnim, {
        toValue: toBack ? 180 : 0,
        duration: FLIP_DURATION_MS,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;
        setFlipped(toBack);
        setFlipAnimating(false);
        if (!toBack) setFace('front');
      });
    },
    [flipAnim]
  );

  // ----- occurrences -----
  const [occurrences, setOccurrences] = useState([]);
  const [occurrenceTotal, setOccurrenceTotal] = useState(occurrenceCount ?? 0);
  const [loadingOccurrences, setLoadingOccurrences] = useState(false);
  const [loadingMoreOccurrences, setLoadingMoreOccurrences] = useState(false);
  const [occurrencesError, setOccurrencesError] = useState(null);
  const occurrencesLoadedRef = useRef(false);

  const loadOccurrences = useCallback(async () => {
    if (occurrencesLoadedRef.current || !phraseRef) return;
    occurrencesLoadedRef.current = true;
    setLoadingOccurrences(true);
    setOccurrencesError(null);
    const data = await fetchPhraseOccurrences(phraseRef, { offset: 0 });
    if (data) {
      setOccurrences(data.occurrences ?? []);
      setOccurrenceTotal(data.total ?? 0);
    } else {
      // Allow a retry on the next flip.
      occurrencesLoadedRef.current = false;
      setOccurrencesError("Couldn't load occurrences.");
    }
    setLoadingOccurrences(false);
  }, [phraseRef]);

  // Lesson cards arrive with a server-computed count; others (vocab) fetch it
  // once in view so the button can still show "In the Quran · N".
  useEffect(() => {
    if (active && occurrenceCount == null && phraseRef) loadOccurrences();
  }, [active, occurrenceCount, phraseRef, loadOccurrences]);

  const onLoadMoreOccurrences = useCallback(async () => {
    if (loadingMoreOccurrences || !phraseRef) return;
    setLoadingMoreOccurrences(true);
    const data = await fetchPhraseOccurrences(phraseRef, {
      offset: occurrences.length,
      limit: PAGE_SIZE,
    });
    if (data?.occurrences?.length) {
      setOccurrences((current) => [...current, ...data.occurrences]);
      setOccurrenceTotal(data.total ?? occurrenceTotal);
    } else {
      // Nothing came back — settle the total to what we have so the button
      // doesn't invite an endless retry.
      setOccurrenceTotal(occurrences.length);
    }
    setLoadingMoreOccurrences(false);
  }, [loadingMoreOccurrences, phraseRef, occurrences.length, occurrenceTotal]);

  const onShowRoots = useCallback(() => {
    if (!rootsAvailable) return;
    setBackMode('roots');
    animateFlip(true);
  }, [rootsAvailable, animateFlip]);

  const onShowOccurrences = useCallback(() => {
    if (!phraseRef) return;
    setBackMode('occurrences');
    animateFlip(true);
    loadOccurrences();
  }, [phraseRef, animateFlip, loadOccurrences]);

  const onFlipBack = useCallback(() => {
    animateFlip(false);
  }, [animateFlip]);

  // ----- new form unlocked -----
  // `{ unlocks, explain }` while the ribbon shows.
  const [unlock, setUnlock] = useState(null);
  // Form ids this card unlocked; their tape peels off on the root-meaning back.
  const [freshForms, setFreshForms] = useState(null);
  const unlockCheckedRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    if (!recorded?.previous || !rootData || unlockCheckedRef.current) return;
    unlockCheckedRef.current = true;
    const unlocks = newlyUnlockedForms({
      previousEntries: recorded.previous,
      words,
      wordForms,
      rootData,
    });
    if (unlocks.length === 0) return;
    setFreshForms(new Set(unlocks.map((u) => formId(u.form))));
    // Not cancelled on cleanup, like the word flight: the card may re-render
    // many times before the word lands.
    loadFormUnlockIntroSeen().then((seen) => {
      setTimeout(() => {
        if (!mountedRef.current || !activeRef.current) return;
        setUnlock({ unlocks, explain: !seen });
      }, Math.max(0, recorded.landsAt - Date.now()));
    });
  }, [recorded, rootData, words, wordForms]);

  useEffect(() => {
    if (!active) setUnlock(null);
  }, [active]);

  // The explainer covers the card's chips, so the chip callout waits for it.
  const chipIntro = useChipIntroActions();
  const chipBlockKey = useRef(Symbol('form-unlock')).current;
  const explaining = Boolean(unlock?.explain);
  useEffect(() => {
    if (!explaining || !chipIntro) return undefined;
    chipIntro.setChipIntroBlocked(chipBlockKey, true);
    return () => chipIntro.setChipIntroBlocked(chipBlockKey, false);
  }, [explaining, chipIntro, chipBlockKey]);

  const markFormIntroSeen = useCallback(() => {
    if (!unlock?.explain) return;
    saveFormUnlockIntroSeen().catch((e) => {
      console.warn('[form-unlock-intro] save failed:', e?.message || e);
    });
  }, [unlock]);

  const onOpenUnlocked = useCallback(() => {
    markFormIntroSeen();
    setUnlock(null);
    onShowRoots();
  }, [markFormIntroSeen, onShowRoots]);

  const onDismissUnlocked = useCallback(() => {
    markFormIntroSeen();
    setUnlock(null);
  }, [markFormIntroSeen]);

  // Root meaning button's centre within the flip-button area, so the ribbon
  // can point at it.
  const [flipRowX, setFlipRowX] = useState(null);
  const [rootButtonCenter, setRootButtonCenter] = useState(null);

  // Claim swipe and hardware back while this card is the one in view and the
  // back face is showing, including while it is still animating closed.
  useEffect(() => {
    if (!active || face !== 'back') return undefined;
    return registerExampleCardBack(onFlipBack);
  }, [active, face, onFlipBack]);

  const frontRotate = flipAnim.interpolate({
    inputRange: [0, 180],
    outputRange: ['0deg', '180deg'],
  });
  const backRotate = flipAnim.interpolate({
    inputRange: [0, 180],
    outputRange: ['180deg', '360deg'],
  });
  const frontOpacity = flipAnim.interpolate({
    inputRange: [0, 89, 90, 180],
    outputRange: [1, 1, 0, 0],
  });
  const backOpacity = flipAnim.interpolate({
    inputRange: [0, 89, 90, 180],
    outputRange: [0, 0, 1, 1],
  });

  // Settled faces use plain opacity (no rotateY) so nested ScrollViews work on
  // Android. During the flip we keep the animated 3D transform.
  const frontFaceStyle = flipAnimating
    ? {
        opacity: frontOpacity,
        transform: [{ perspective: 1200 }, { rotateY: frontRotate }],
      }
    : { opacity: flipped ? 0 : 1 };
  const backFaceStyle = flipAnimating
    ? {
        opacity: backOpacity,
        transform: [{ perspective: 1200 }, { rotateY: backRotate }],
      }
    : { opacity: flipped ? 1 : 0 };

  const roomForBody = Math.max(0, fitSlot - fitFooter);
  // Once the word and definition hit their smallest size, the slot scrolls.
  const fitOverflows =
    textScale <= MIN_TEXT_SCALE + 0.02 && fitBody + fitFooter > fitSlot + 1;
  useEffect(() => {
    if (!footer || fitSlot <= 0 || fitBody <= 0 || roomForBody <= 0) return;
    if (fitBody <= roomForBody + 1) return;
    setTextScale((current) => {
      const next = Math.max(MIN_TEXT_SCALE, current * (roomForBody / fitBody));
      return next < current - 0.015 ? next : current;
    });
  }, [footer, fitSlot, fitBody, fitFooter, roomForBody]);

  const translation = pickPhraseTranslation(translations);
  const isSingleWord = words.length === 1;
  const frontSenses = isSingleWord
    ? (wordMeanings[0]?.form?.meanings ?? []).filter(Boolean)
    : [];
  const frontMeaning = frontSenses.length > 0 ? null : translation;
  const occurrencesAvailable = Boolean(phraseRef);

  const cardBody = (
    <>
      <View ref={phraseViewRef} collapsable={false}>
        <Text style={styles.phrase}>
          {words.map((w, i) => (
            <Text key={`${w.wordNo}-${i}`}>
              {i > 0 ? ' ' : ''}
              <ArabicWord
                text={w.text}
                root={w.grammar?.root}
                partOfSpeech={w.grammar?.partOfSpeech}
                fontSize={(isSingleWord ? 46 : 38) * (footer ? textScale : 1)}
              />
            </Text>
          ))}
        </Text>
      </View>

      <View style={styles.divider} />

      {noQuranExample ? (
        <Text style={styles.noQuranNote}>No example in the Quran</Text>
      ) : frontSenses.length > 0 ? (
        <MeaningList
          meanings={frontSenses}
          scale={footer ? textScale : 1}
        />
      ) : frontMeaning ? (
        <Text
          style={[
            styles.translation,
            footer && textScale < 1
              ? {
                  fontSize: 19 * textScale,
                  lineHeight: Math.round(27 * textScale),
                }
              : null,
          ]}
        >
          “{frontMeaning}”
        </Text>
      ) : (
        <Text style={styles.translationMissing}>
          No translation available
        </Text>
      )}

      {isSingleWord ? (
        <WordGrammarBlock
          word={words[0]}
          isOnly
          chapterKey={chapterKey}
          ruleKey={ruleKey}
          onSubtleCard={noQuranExample}
          active={active && !flipped}
        />
      ) : (
        <View style={styles.wordBlocks}>
          {words.map((w, i) => (
            <WordGrammarBlock
              key={`${w.wordNo ?? w.text}-${i}`}
              word={w}
              meaning={
                wordMeanings[i]?.meaning ??
                (Array.isArray(translations)
                  ? pickTranslationText(translations[i])
                  : null)
              }
              chapterKey={chapterKey}
              ruleKey={ruleKey}
              onSubtleCard={noQuranExample}
              active={active && !flipped}
            />
          ))}
        </View>
      )}
    </>
  );

  const ribbonArrowX =
    unlock &&
    !unlock.explain &&
    !noQuranExample &&
    rootsAvailable &&
    showRootMeaning &&
    flipRowX != null &&
    rootButtonCenter != null
      ? flipRowX + rootButtonCenter
      : null;

  return (
    <View style={styles.outer}>
      <View style={styles.flipInner}>
        <Animated.View
          style={[
            styles.card,
            noQuranExample && styles.cardForged,
            frontFaceStyle,
          ]}
          pointerEvents={flipped ? 'none' : 'auto'}
        >
          <View style={styles.header}>
            {audioRefs.length > 0 ? (
              <SpeakerButton onPress={onPressSpeaker} />
            ) : (
              <View />
            )}
            {title ? (
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
            ) : null}
            {inVocab ? (
              <Animated.View
                accessible
                accessibilityLabel="Words on this card are in your vocab"
                style={[
                  styles.inVocab,
                  {
                    opacity: inVocabAnim,
                    transform: [
                      {
                        scale: inVocabAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.6, 1],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <OpenBookIcon color={COLORS.primary} size={0.7} />
                <Text style={styles.inVocabText}>In vocab</Text>
              </Animated.View>
            ) : null}
          </View>

          {footer ? (
            <ScrollView
              style={styles.fitSlot}
              contentContainerStyle={styles.fitSlotContent}
              scrollEnabled={fitOverflows}
              showsVerticalScrollIndicator={fitOverflows}
              nestedScrollEnabled
              onLayout={(e) => {
                const height = e.nativeEvent.layout.height;
                setFitSlot((prev) => sameHeight(prev, height));
              }}
            >
              <View style={styles.fitBody}>
                <View
                  collapsable={false}
                  style={styles.fitBodyContent}
                  onLayout={(e) => {
                    const height = e.nativeEvent.layout.height;
                    setFitBody((prev) => sameHeight(prev, height));
                  }}
                >
                  {cardBody}
                </View>
              </View>
              <View
                collapsable={false}
                onLayout={(e) => {
                  const height = e.nativeEvent.layout.height;
                  setFitFooter((prev) => sameHeight(prev, height));
                }}
              >
                {footer}
              </View>
            </ScrollView>
          ) : (
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={styles.bodyScrollContent}
              nestedScrollEnabled
            >
              {cardBody}
            </ScrollView>
          )}

          {!noQuranExample ? (
            <View style={styles.flipArea}>
              <View
                style={styles.flipButtons}
                onLayout={(e) => setFlipRowX(e.nativeEvent.layout.x)}
              >
                {rootsAvailable && showRootMeaning ? (
                  <Tap
                    onLayout={(e) => {
                      const { x, width } = e.nativeEvent.layout;
                      setRootButtonCenter(x + width / 2);
                    }}
                    onPress={unlock ? onOpenUnlocked : onShowRoots}
                    accessibilityRole="button"
                    accessibilityLabel="Show root meaning"
                    style={({ pressed }) => [
                      styles.flipButton,
                      pressed && styles.flipButtonPressed,
                    ]}
                  >
                    <Text style={styles.flipButtonText}>Root meaning ↺</Text>
                  </Tap>
                ) : null}

                {occurrencesAvailable ? (
                  <Tap
                    onPress={onShowOccurrences}
                    accessibilityRole="button"
                    accessibilityLabel="Show where this occurs in the Quran"
                    style={({ pressed }) => [
                      styles.occurrencesButton,
                      pressed && styles.flipButtonPressed,
                    ]}
                  >
                    <Text style={styles.occurrencesButtonText}>
                      {occurrenceTotal > 0
                        ? `In the Quran · ${occurrenceTotal} ↺`
                        : 'In the Quran ↺'}
                    </Text>
                  </Tap>
                ) : null}
              </View>
              {ribbonArrowX != null ? (
                <FormUnlockedBanner
                  unlocks={unlock.unlocks}
                  arrowX={ribbonArrowX}
                  onOpen={onOpenUnlocked}
                  onDismiss={onDismissUnlocked}
                />
              ) : null}
            </View>
          ) : null}

          {unlock && ribbonArrowX == null ? (
            <FormUnlockedBanner
              unlocks={unlock.unlocks}
              explain={unlock.explain}
              onOpen={onOpenUnlocked}
              onDismiss={onDismissUnlocked}
            />
          ) : null}
        </Animated.View>

        <Animated.View
          style={[
            styles.card,
            styles.cardBack,
            backMode === 'occurrences' && styles.cardBackOccurrences,
            backFaceStyle,
          ]}
          pointerEvents={flipped ? 'auto' : 'none'}
        >
          {backMode === 'occurrences' ? (
            <OccurrencesBack
              words={words}
              translation={translation}
              chapterKey={chapterKey}
              occurrences={occurrences}
              total={occurrenceTotal}
              loading={loadingOccurrences}
              loadingMore={loadingMoreOccurrences}
              error={occurrencesError}
              hasMore={occurrences.length < occurrenceTotal}
              onLoadMore={onLoadMoreOccurrences}
              onFlipBack={onFlipBack}
            />
          ) : (
            <CardBack
              roots={roots}
              currentForms={currentForms}
              unlockedForms={face === 'back' ? freshForms : null}
              revealReady={flipped}
              loading={loadingRoots}
              onFlipBack={onFlipBack}
            />
          )}
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
  },
  fitSlot: {
    flex: 1,
  },
  fitSlotContent: {
    flexGrow: 1,
  },
  fitBody: {
    flex: 1,
    justifyContent: 'flex-start',
  },
  fitBodyContent: {
    flexShrink: 0,
  },
  bodyScroll: {
    flex: 1,
  },
  bodyScrollContent: {
    flexGrow: 1,
  },
  flipInner: {
    flex: 1,
    minHeight: 120,
  },
  card: {
    flex: 1,
    backfaceVisibility: 'hidden',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    paddingVertical: 18,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardForged: {
    backgroundColor: COLORS.surfaceAlt,
  },
  cardBack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.root,
    borderColor: COLORS.root,
  },
  cardBackOccurrences: {
    backgroundColor: COLORS.panelDeep,
    borderColor: COLORS.panelDeep,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 8,
  },
  inVocab: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.accent,
  },
  inVocabText: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  title: {
    ...TEXT.kicker,
    flexShrink: 1,
    color: COLORS.textMuted,
    fontSize: 12,
    letterSpacing: 1,
    textAlign: 'right',
  },
  speakerButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primarySoft,
  },
  speakerButtonPressed: {
  },
  speakerGlyph: {
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 14,
    marginLeft: 2,
  },
  phrase: {
    fontFamily: FONTS.arabic,
    textAlign: 'center',
    writingDirection: 'rtl',
    marginBottom: 4,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.borderStrong,
    marginTop: 16,
    marginBottom: 16,
  },
  translation: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontStyle: 'italic',
    lineHeight: 27,
    textAlign: 'center',
    marginBottom: 18,
  },
  meaningList: {
    flexDirection: 'row',
    gap: 14,
    alignSelf: 'center',
    maxWidth: '100%',
    marginBottom: 18,
  },
  meaningListWide: {
    alignSelf: 'stretch',
  },
  meaningColumn: {
    flexShrink: 1,
    gap: 6,
  },
  meaningColumnHalf: {
    flex: 1,
    flexBasis: 0,
  },
  meaningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  meaningDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: COLORS.root,
    opacity: 0.7,
  },
  meaningText: {
    flexShrink: 1,
    color: COLORS.textPrimary,
  },
  translationMissing: {
    color: COLORS.textMuted,
    fontSize: 15,
    fontStyle: 'italic',
    textAlign: 'center',
    marginBottom: 18,
  },
  noQuranNote: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 18,
  },
  singleGrammar: {
    marginBottom: 4,
  },
  wordBlocks: {
    gap: 8,
    marginBottom: 4,
  },
  wordBlock: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADII.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  wordBlockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  wordBlockTitle: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  wordRole: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  wordMeaning: {
    marginTop: 2,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  wordBlockToggle: {
    color: COLORS.textMuted,
    fontSize: 18,
    fontWeight: '600',
    width: 18,
    textAlign: 'center',
  },
  wordBlockBody: {
    marginTop: 8,
  },
  flipArea: {
    alignSelf: 'stretch',
    marginTop: 12,
    zIndex: 5,
  },
  flipButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  flipButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    borderColor: COLORS.rootLetters,
    backgroundColor: COLORS.rootSoft,
  },
  flipButtonPressed: {
  },
  flipButtonText: {
    color: COLORS.rootLetters,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  occurrencesButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  occurrencesButtonText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  backInner: {
    flex: 1,
  },
  backHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  backBadge: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.onRoot,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  backBadgeText: {
    ...TEXT.kicker,
    color: COLORS.onRoot,
    fontSize: 12,
    letterSpacing: 1.2,
  },
  backDoneButton: {
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    backgroundColor: COLORS.glassStrong,
  },
  backDoneButtonPressed: {
  },
  backDoneButtonText: {
    color: COLORS.onRoot,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  backScroll: {
    flex: 1,
  },
  backScrollContent: {
    paddingBottom: 8,
  },
  backRootBlock: {
    marginBottom: 14,
  },
  rootLetters: {
    fontFamily: FONTS.arabic,
    color: COLORS.onRoot,
    fontSize: 32,
    lineHeight: 60,
    textAlign: 'center',
    writingDirection: 'rtl',
    marginBottom: 4,
  },
  rootTransliteration: {
    color: COLORS.onRoot,
    opacity: 0.85,
    fontSize: 14,
    fontStyle: 'italic',
    textAlign: 'center',
    marginBottom: 8,
  },
  cloudPanel: {
    marginTop: 4,
  },
  backEmpty: {
    color: COLORS.onRoot,
    opacity: 0.8,
    fontSize: 14,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 16,
  },
  backLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 20,
  },
  backLoadingText: {
    color: COLORS.onRoot,
    fontSize: 14,
  },
});
