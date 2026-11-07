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
import { COLORS, FONTS, RADII } from '../theme';
import { fetchRootMeaning } from '../utils/rootMeaning';
import { fetchWordGrammar, wordGrammarKey } from '../utils/wordGrammar';
import { grammarChips, roleFromPartOfSpeech } from '../utils/grammar';
import { registerExampleCardBack } from '../utils/exampleCardBack';
import { fetchPhraseOccurrences, PAGE_SIZE } from '../utils/phraseOccurrences';
import { playWordAudioSequence } from '../utils/wordAudio';
import ArabicWord from './ArabicWord';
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
  stripDiacritics,
} from '../utils/vocab';

// Root-meaning letters come back as "ر/ح/م"; vocab stores "رحم".
function rootKey(root) {
  return stripDiacritics(String(root ?? '')).replace(/[^\u0621-\u063F\u0641-\u064A\u0671]/g, '');
}

/** The corpus root a root-meaning payload was looked up by. */
function payloadRootKey(entry) {
  return rootKey(entry?.root ?? entry?.letters);
}

const FLIP_DURATION_MS = 350;
// Lets the reveal scroll settle and the learner read the word before it flies.
const VOCAB_FLY_DELAY_MS = 550;
// Match VocabFlyLayer / VocabContext so the badge appears as words land.
const VOCAB_FLIGHT_MS = 650;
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

function SpeakerButton({ onPress }) {
  return (
    <Pressable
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
    </Pressable>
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

function MeaningCloud({ forms, cloud, learnedForms, currentForms }) {
  return (
    <View style={styles.cloudPanel}>
      <MeaningBars
        forms={forms}
        cloud={cloud}
        learnedForms={learnedForms}
        currentForms={currentForms}
      />
    </View>
  );
}

function CardBack({ roots, currentForms, loading, onFlipBack }) {
  const { entries } = useVocab();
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
        <Pressable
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
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.backLoading}>
          <ActivityIndicator size="small" color={COLORS.onRoot} />
          <Text style={styles.backLoadingText}>Loading…</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.backScroll}
          contentContainerStyle={styles.backScrollContent}
          showsVerticalScrollIndicator
          nestedScrollEnabled
        >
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
                  />
                ) : null}
              </View>
            ))
          ) : (
            <Text style={styles.backEmpty}>
              No root meaning available for this example.
            </Text>
          )}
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
}) {
  const chapterKey =
    chapterKeyProp ?? getChapterForRule(ruleKey)?.key ?? null;
  const [fetchedGrammar, setFetchedGrammar] = useState(null);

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

    const added = recordCard(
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
    if (added.length === 0) {
      showInVocab();
      return undefined;
    }
    setTimeout(
      showInVocab,
      VOCAB_FLY_DELAY_MS + VOCAB_FLIGHT_MS + (added.length - 1) * VOCAB_STAGGER_MS
    );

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
        const meaning = formMeaning(form);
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

  const translation = pickPhraseTranslation(translations);
  const isSingleWord = words.length === 1;
  const frontMeaning = isSingleWord
    ? wordMeanings[0]?.meaning ?? translation
    : translation;
  const occurrencesAvailable = Boolean(phraseRef);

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

          <View ref={phraseViewRef} collapsable={false}>
            <Text style={styles.phrase}>
              {words.map((w, i) => (
                <Text key={`${w.wordNo}-${i}`}>
                  {i > 0 ? ' ' : ''}
                  <ArabicWord
                    text={w.text}
                    root={w.grammar?.root}
                    partOfSpeech={w.grammar?.partOfSpeech}
                    fontSize={isSingleWord ? 46 : 38}
                  />
                </Text>
              ))}
            </Text>
          </View>

          <View style={styles.divider} />

          {noQuranExample ? (
            <Text style={styles.noQuranNote}>No example in the Quran</Text>
          ) : frontMeaning ? (
            <Text style={styles.translation}>“{frontMeaning}”</Text>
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

          {!noQuranExample ? (
            <View style={styles.flipButtons}>
              {rootsAvailable && showRootMeaning ? (
                <Pressable
                  onPress={onShowRoots}
                  accessibilityRole="button"
                  accessibilityLabel="Show root meaning"
                  style={({ pressed }) => [
                    styles.flipButton,
                    pressed && styles.flipButtonPressed,
                  ]}
                >
                  <Text style={styles.flipButtonText}>Root meaning ↺</Text>
                </Pressable>
              ) : null}

              {occurrencesAvailable ? (
                <Pressable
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
                </Pressable>
              ) : null}
            </View>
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
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  cardForged: {
    backgroundColor: COLORS.surfaceAlt,
    shadowOpacity: 0.03,
    elevation: 0,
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
    backgroundColor: COLORS.surfaceDeep,
    borderColor: COLORS.surfaceDeep,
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
    flexShrink: 1,
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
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
    opacity: 0.6,
    transform: [{ scale: 0.94 }],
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
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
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
  flipButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
  },
  flipButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    borderColor: COLORS.root,
    backgroundColor: COLORS.rootSoft,
  },
  flipButtonPressed: {
    opacity: 0.6,
  },
  flipButtonText: {
    color: COLORS.root,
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
    color: COLORS.onRoot,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  backDoneButton: {
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  backDoneButtonPressed: {
    opacity: 0.6,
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
