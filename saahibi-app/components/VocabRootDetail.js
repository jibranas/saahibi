import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { COLORS, FONTS, RADII, TEXT } from '../theme';
import Tap from './Tap';
import { shortMeaning, useRootMeaning } from '../utils/useRootMeaning';
import { grammarLesson, missText, WEAKNESS_LABEL } from '../utils/progress';
import { DIMENSION_LABELS } from '../utils/quizQuestions';
import { cleanGloss, learnedFormsOf, stripDiacritics } from '../utils/vocab';
import { registerVocabBack } from '../utils/vocabBack';
import ArabicWord from './ArabicWord';
import ExampleCard from './ExampleCard';
import MeaningBars from './MeaningBars';
import { rootProgress, rootProgressLabel, spacedRoot } from './VocabRootGrid';
import { LessonLink } from './WeakAreas';

const COLUMNS = 3;
const TILE_GAP = 8;
const CARD_HEIGHT_SHARE = 0.97;
const OPEN_SPRING = { friction: 9, tension: 60, useNativeDriver: true };
const CLOSE_MS = 180;
const PANEL_MAX_SHARE = 0.65;
const HEADER_GAP = 12;

function toCardProps(entry) {
  const ref = entry.ref;
  const located =
    ref?.surahId != null && ref?.ayahNo != null && ref?.wordNo != null;
  return {
    key: entry.key,
    surahId: ref?.surahId,
    ayahNo: ref?.ayahNo,
    phraseRef: located
      ? `${ref.surahId}:${ref.ayahNo}:${ref.wordNo}`
      : undefined,
    // With a ref the card fetches full grammar itself; otherwise fall back to
    // what was stored when the word was collected.
    words: [
      ref
        ? { wordNo: ref.wordNo, text: entry.text }
        : {
            text: entry.text,
            grammar: {
              root: entry.root,
              lemma: entry.lemma,
              partOfSpeech: entry.partOfSpeech ?? 'N',
            },
          },
    ],
    translations: entry.gloss,
    ruleKey: entry.ruleKey,
    text: entry.text,
    root: entry.root,
    partOfSpeech: entry.partOfSpeech,
  };
}

function tileGloss(gloss) {
  if (gloss && typeof gloss === 'object') {
    return cleanGloss(gloss.en ?? Object.values(gloss).find(Boolean));
  }
  return cleanGloss(gloss);
}

/** One collected word in the 3-column grid; tap to open its full card. */
function WordTile({ item, weak, onPress }) {
  if (!item) return <View style={styles.tileSpacer} />;
  const gloss = tileGloss(item.translations);
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.text}${gloss ? `, ${gloss}` : ''}${weak ? ', needs practice' : ''}`}
      style={({ pressed }) => [
        styles.tile,
        weak && styles.tileWeak,
        pressed && styles.tilePressed,
      ]}
    >
      {weak ? <View style={styles.tileDot} /> : null}
      <ArabicWord
        text={item.text}
        root={item.root}
        partOfSpeech={item.partOfSpeech}
        fontSize={24}
        style={styles.tileArabic}
      />
      {gloss ? (
        <Text style={styles.tileGloss} numberOfLines={2}>
          {gloss}
        </Text>
      ) : null}
    </Tap>
  );
}

function Chevron({ progress }) {
  const rotate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });
  return (
    <Animated.View style={[styles.chevronBox, { transform: [{ rotate }] }]}>
      <View style={styles.chevron} />
    </Animated.View>
  );
}

/** A quiz item's ref (`exact:4:11:71@ACC`) in the card's form (`4:11:71`). */
function cardRef(ref) {
  return String(ref ?? '')
    .replace(/^[a-z]+:/i, '')
    .replace(/@.*$/, '')
    .split(',')[0];
}

/**
 * Open misses grouped by the page (word card) they were made on: matched by
 * the card's phrase ref, else by the word without diacritics. A miss on a
 * form that isn't collected goes on the first card, so none is lost.
 */
function missesByPage(pages, misses) {
  const byPage = pages.map(() => []);
  for (const miss of misses ?? []) {
    const ref = cardRef(miss.ref);
    let index = ref ? pages.findIndex((p) => p.phraseRef === ref) : -1;
    if (index < 0 && miss.word) {
      const bare = stripDiacritics(miss.word);
      index = pages.findIndex((p) => stripDiacritics(p.text) === bare);
    }
    if (index < 0) index = 0;
    if (byPage[index]) byPage[index].push(miss);
  }
  return byPage;
}

function MissDetail({ miss, pageText, onOpenLesson }) {
  const dimension = miss.type === 'rule' ? DIMENSION_LABELS[miss.dimension] : null;
  const otherForm =
    miss.word && stripDiacritics(miss.word) !== stripDiacritics(pageText ?? '');
  return (
    <View style={styles.missBlock}>
      <View style={styles.missTagRow}>
        <View style={styles.missTag}>
          <Text style={styles.missTagText}>
            {WEAKNESS_LABEL[miss.type]}
            {dimension ? ` · ${dimension}` : ''}
          </Text>
        </View>
        {otherForm ? (
          <Text style={styles.missWord}>
            on <Text style={styles.missWordArabic}>{miss.word}</Text>
          </Text>
        ) : null}
      </View>
      {miss.chosen || miss.correct ? (
        <Text style={styles.missAnswers}>
          <Text style={styles.missChosen}>✕ {miss.chosen ?? '—'}</Text>
          <Text style={styles.missArrow}>{'   →   '}</Text>
          <Text style={styles.missCorrect}>✓ {miss.correct ?? '—'}</Text>
        </Text>
      ) : (
        <Text style={styles.missLine}>{missText(miss, { labeled: false })}</Text>
      )}
      {miss.type === 'rule' ? (
        <LessonLink
          lesson={grammarLesson(miss.lessonKey, miss.dimension)}
          onOpenLesson={onOpenLesson}
        />
      ) : null}
    </View>
  );
}

/** The learner's mistakes on one word card, shown inside the card. */
function CardMisses({ misses, pageText, onOpenLesson }) {
  if (misses.length === 0) return null;
  return (
    <View style={styles.cardMisses}>
      <Text style={styles.cardMissesTitle}>Weaknesses</Text>
      {misses.map((miss) => (
        <MissDetail
          key={`${miss.at}-${miss.type}`}
          miss={miss}
          pageText={pageText}
          onOpenLesson={onOpenLesson}
        />
      ))}
    </View>
  );
}

/**
 * One root's collected words as a 3-column grid; tap a word to open its full
 * example card over the grid. The red header holds the root's meanings: tap
 * it to slide every form and its meanings down over the words.
 */
export default function VocabRootDetail({
  group,
  onBack,
  insight,
  onOpenLesson,
}) {
  const { loading, data } = useRootMeaning(group.root);
  const meaning = group.root ? shortMeaning(data) : null;
  const particle = !group.root;
  const pages = useMemo(() => group.data.map(toCardProps), [group.data]);
  const learnedForms = useMemo(
    () => learnedFormsOf(group.data, data),
    [group.data, data]
  );
  const hasForms = data?.forms?.length > 0 || data?.cloud?.length > 0;
  const senses = data?.summary?.senses ?? [];
  const canExpand = !particle;
  const headerColor = insight?.status === 'weak' ? COLORS.weakFill : COLORS.strongFill;

  const byPage = useMemo(
    () => missesByPage(pages, insight?.status === 'weak' ? insight.misses : []),
    [pages, insight]
  );
  const gridData = useMemo(() => {
    const padded = [...pages];
    while (padded.length % COLUMNS !== 0) padded.push(null);
    return padded;
  }, [pages]);
  const [openIndex, setOpenIndex] = useState(null);
  const [cardMounted, setCardMounted] = useState(false);
  const cardProgress = useRef(new Animated.Value(0)).current;
  const [bodyHeight, setBodyHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [panelMounted, setPanelMounted] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (expanded) {
      setPanelMounted(true);
      Animated.spring(progress, { toValue: 1, ...OPEN_SPRING }).start();
      return undefined;
    }
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: CLOSE_MS,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setPanelMounted(false);
    });
    return () => anim.stop();
  }, [expanded, progress]);

  const cardOpen = openIndex != null;
  const [shownIndex, setShownIndex] = useState(null);
  useEffect(() => {
    if (cardOpen) {
      setShownIndex(openIndex);
      setCardMounted(true);
      Animated.spring(cardProgress, { toValue: 1, ...OPEN_SPRING }).start();
      return undefined;
    }
    const anim = Animated.timing(cardProgress, {
      toValue: 0,
      duration: CLOSE_MS,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setCardMounted(false);
    });
    return () => anim.stop();
  }, [cardOpen, openIndex, cardProgress]);

  const toggle = useCallback(() => setExpanded((e) => !e), []);
  const collapse = useCallback(() => setExpanded(false), []);
  const closeCard = useCallback(() => setOpenIndex(null), []);

  useEffect(
    () =>
      registerVocabBack(() => {
        if (cardOpen) closeCard();
        else if (expanded) collapse();
        else onBack();
      }),
    [cardOpen, closeCard, expanded, collapse, onBack]
  );

  const renderTile = useCallback(
    ({ item, index }) => (
      <WordTile
        item={item}
        weak={item ? (byPage[index]?.length ?? 0) > 0 : false}
        onPress={() => setOpenIndex(index)}
      />
    ),
    [byPage]
  );

  const shownPage = shownIndex != null ? pages[shownIndex] : null;
  const cardOpacity = cardProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });
  const cardScale = cardProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });
  const cardDimOpacity = cardProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.35],
  });

  const panelTranslate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-24, 0],
  });
  const panelOpacity = progress.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [0, 1, 1],
  });
  const dimOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.35],
  });

  const headerContent = (
    <>
      {particle ? (
        <Text style={styles.particleTitle}>{group.title}</Text>
      ) : (
        <>
          <Text style={styles.rootLetters}>{spacedRoot(group.root)}</Text>
          {data?.transliteration ? (
            <Text style={styles.transliteration}>{data.transliteration}</Text>
          ) : null}
          {meaning ? (
            <Text style={styles.meaning} numberOfLines={2}>
              {meaning}
            </Text>
          ) : null}
        </>
      )}
      <View style={styles.metaRow}>
        <Text style={styles.count}>
          {rootProgressLabel(rootProgress(group, data), { suffix: ' learned' })}
        </Text>

        {canExpand ? (
          <>
            <Text style={styles.metaDivider}>·</Text>
            <Text style={styles.seeAll}>
              {expanded ? 'Hide meanings' : 'See all meanings'}
            </Text>
            <Chevron progress={progress} />
          </>
        ) : null}
      </View>
    </>
  );

  return (
    <View style={styles.root}>
      <Tap
        onPress={onBack}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Back to all roots"
        style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
      >
        <Text style={styles.backText}>‹ All roots</Text>
      </Tap>

      <View
        style={styles.body}
        onLayout={(e) => setBodyHeight(e.nativeEvent.layout.height)}
      >
        <View
          style={styles.headerWrap}
          onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        >
          {canExpand ? (
            <Tap
              onPress={toggle}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={`${expanded ? 'Hide' : 'See all'} meanings of root ${group.root}`}
              style={({ pressed }) => [
                styles.strip,
                { backgroundColor: headerColor },
                expanded && styles.stripOpen,
                pressed && styles.stripPressed,
              ]}
            >
              {headerContent}
            </Tap>
          ) : (
            <View style={[styles.strip, styles.stripParticle]}>
              {headerContent}
            </View>
          )}
        </View>


        <FlatList
          style={styles.grid}
          contentContainerStyle={styles.gridContent}
          columnWrapperStyle={styles.gridRow}
          data={gridData}
          numColumns={COLUMNS}
          keyExtractor={(item, index) => item?.key ?? `spacer-${index}`}
          renderItem={renderTile}
          extraData={byPage}
          showsVerticalScrollIndicator={false}
        />

        {cardMounted && shownPage ? (
          <View
            style={[styles.cardOverlay, { top: headerHeight }]}
            pointerEvents={cardOpen ? 'auto' : 'none'}
          >
            <Animated.View
              style={[StyleSheet.absoluteFill, styles.dim, { opacity: cardDimOpacity }]}
            >
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={closeCard}
                accessibilityLabel="Close word"
              />
            </Animated.View>
            <Animated.View
              style={[
                styles.cardHolder,
                {
                  height: Math.max(
                    320,
                    (bodyHeight - headerHeight) * CARD_HEIGHT_SHARE
                  ),
                  opacity: cardOpacity,
                  transform: [{ scale: cardScale }],
                },
              ]}
            >
              <ExampleCard
                key={shownPage.key}
                surahId={shownPage.surahId}
                ayahNo={shownPage.ayahNo}
                words={shownPage.words}
                translations={shownPage.translations}
                ruleKey={shownPage.ruleKey}
                phraseRef={shownPage.phraseRef}
                active={cardOpen}
                autoPlay={cardOpen}
                collectVocab={false}
                showRootMeaning={false}
                footer={
                  <CardMisses
                    misses={byPage[shownIndex] ?? []}
                    pageText={shownPage.text}
                    onOpenLesson={onOpenLesson}
                  />
                }
              />
            </Animated.View>
          </View>
        ) : null}

        {panelMounted && headerHeight > 0 ? (
          <View
            style={[
              styles.overlay,
              { top: headerHeight - HEADER_GAP - RADII.lg },
            ]}
            pointerEvents={expanded ? 'auto' : 'none'}
          >
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                styles.dim,
                { top: RADII.lg, opacity: dimOpacity },
              ]}
            >
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={collapse}
                accessibilityLabel="Hide meanings"
              />
            </Animated.View>
            <Animated.View
              style={[
                styles.panel,
                { backgroundColor: headerColor },
                {
                  maxHeight: Math.max(160, bodyHeight * PANEL_MAX_SHARE),
                  opacity: panelOpacity,
                  transform: [{ translateY: panelTranslate }],
                },
              ]}
            >
              <ScrollView
                contentContainerStyle={styles.panelContent}
                showsVerticalScrollIndicator={false}
                nestedScrollEnabled
              >
                {senses.length > 0 ? (
                  <View style={styles.senses}>
                    <Text style={styles.sensesTitle}>Meanings in the Quran</Text>
                    {senses.map((sense) => (
                      <Text key={sense} style={styles.sense}>
                        {`\u2022 ${sense}`}
                      </Text>
                    ))}
                  </View>
                ) : null}
                {loading ? (
                  <ActivityIndicator size="small" color={COLORS.onRoot} />
                ) : hasForms ? (
                  <MeaningBars
                    forms={data.forms}
                    cloud={data.cloud}
                    learnedForms={learnedForms}
                  />
                ) : (
                  <Text style={styles.panelEmpty}>
                    No root meaning available yet.
                  </Text>
                )}
              </ScrollView>
            </Animated.View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  back: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    marginBottom: 8,
  },
  backPressed: {
  },
  backText: {
    color: COLORS.primary,
    fontSize: 15,
  },
  body: {
    flex: 1,
  },
  headerWrap: {
    zIndex: 3,
    elevation: 3,
    paddingBottom: HEADER_GAP,
  },
  strip: {
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 10,
    paddingHorizontal: 16,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.root,
  },
  stripOpen: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  stripPressed: {
  },
  stripParticle: {
    backgroundColor: COLORS.panelDeep,
    paddingVertical: 14,
  },
  rootLetters: {
    fontFamily: FONTS.arabic,
    color: COLORS.onRoot,
    fontSize: 32,
    lineHeight: 60,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  transliteration: {
    color: COLORS.onRoot,
    opacity: 0.85,
    fontSize: 14,
    fontStyle: 'italic',
    textAlign: 'center',
    marginBottom: 4,
  },
  meaning: {
    color: COLORS.onRoot,
    opacity: 0.9,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 8,
  },
  particleTitle: {
    color: COLORS.onPanel,
    fontSize: 16,
    fontStyle: 'italic',
    marginBottom: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  count: {
    color: COLORS.onRoot,
    opacity: 0.75,
    fontSize: 12,
  },
  missLine: {
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 20,
  },
  missType: {
    fontWeight: '700',
  },
  missBlock: {
    gap: 3,
  },
  missAnswers: {
    fontSize: 14,
    lineHeight: 20,
  },
  missChosen: {
    color: COLORS.weak,
    fontWeight: '600',
    textDecorationLine: 'line-through',
  },
  missArrow: {
    color: COLORS.textMuted,
  },
  missCorrect: {
    color: COLORS.strong,
    fontWeight: '700',
  },
  missTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  missWord: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  missWordArabic: {
    fontFamily: FONTS.arabic,
    color: COLORS.textPrimary,
    fontSize: 15,
  },
  missTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.weakSoft,
  },
  missTagText: {
    ...TEXT.kicker,
    color: COLORS.weak,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  cardMisses: {
    gap: 8,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.borderStrong,
  },
  cardMissesTitle: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 0.6,
  },
  metaDivider: {
    color: COLORS.onRoot,
    opacity: 0.5,
    fontSize: 12,
  },
  seeAll: {
    color: COLORS.onRoot,
    fontSize: 12,
    textDecorationLine: 'underline',
  },
  chevronBox: {
    width: 12,
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevron: {
    width: 6,
    height: 6,
    marginTop: -3,
    borderRightWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: COLORS.onRoot,
    transform: [{ rotate: '45deg' }],
  },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
    elevation: 2,
  },
  dim: {
    backgroundColor: COLORS.shadow,
  },
  panel: {
    backgroundColor: COLORS.root,
    borderBottomLeftRadius: RADII.lg,
    borderBottomRightRadius: RADII.lg,
    paddingTop: RADII.lg,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  panelContent: {
    paddingHorizontal: 12,
    paddingBottom: 14,
  },
  senses: {
    gap: 4,
    paddingHorizontal: 4,
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.onRoot,
  },
  sensesTitle: {
    ...TEXT.kicker,
    color: COLORS.onRoot,
    opacity: 0.85,
    fontSize: 13,
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  sense: {
    color: COLORS.onRoot,
    fontSize: 14,
    lineHeight: 20,
  },
  panelEmpty: {
    color: COLORS.onRoot,
    fontSize: 13,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 12,
  },
  grid: {
    flex: 1,
  },
  gridContent: {
    gap: TILE_GAP,
    paddingBottom: 16,
  },
  gridRow: {
    gap: TILE_GAP,
  },
  tile: {
    flex: 1,
    minHeight: 104,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  tileWeak: {
    borderWidth: 1,
    borderColor: COLORS.weakBorder,
  },
  tilePressed: {
  },
  tileSpacer: {
    flex: 1,
  },
  tileDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.weak,
  },
  tileArabic: {
    textAlign: 'center',
  },
  tileGloss: {
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
  },
  cardOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1,
    elevation: 1,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  cardHolder: {
    width: '100%',
  },
});
