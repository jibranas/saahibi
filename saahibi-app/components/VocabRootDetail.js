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

import { getRuleByKey } from '../data/rules';
import { COLORS, FONTS, RADII } from '../theme';
import { shortMeaning, useRootMeaning } from '../utils/useRootMeaning';
import { missText } from '../utils/progress';
import { learnedFormsOf } from '../utils/vocab';
import { registerVocabBack } from '../utils/vocabBack';
import ExampleCard from './ExampleCard';
import MeaningBars from './MeaningBars';
import { rootProgress, rootProgressLabel, spacedRoot } from './VocabRootGrid';

const MAX_DOTS = 12;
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
  };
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

/**
 * What is weak about this root: a headline, the last few mistakes (what was
 * chosen, what was right), and a weak word form on the current card.
 * Recovery stays in the background: no count of how many right answers it
 * still needs.
 */
function StatusPanel({ insight, weakRule, onPractice }) {
  const weak = insight?.status === 'weak';
  if (!weak && !weakRule) return null;
  const misses = weak ? insight.misses : [];
  return (
    <View style={[styles.status, weak && styles.statusWeak]}>
      {weak ? (
        <Text style={[styles.statusHeadline, styles.textWeak]}>{insight.headline}</Text>
      ) : null}
      {misses.map((miss) => (
        <Text key={`${miss.at}-${miss.type}`} style={styles.missLine} numberOfLines={2}>
          {miss.word ? <Text style={styles.missWord}>{miss.word}  </Text> : null}
          {missText(miss, { labeled: false })}
        </Text>
      ))}
      {weakRule ? (
        <Text style={styles.missLine} numberOfLines={1}>
          Word form needs practice: {weakRule.simpleTitle}
        </Text>
      ) : null}
      {weak && onPractice ? (
        <Pressable
          onPress={onPractice}
          accessibilityRole="button"
          style={({ pressed }) => [styles.statusButton, pressed && styles.backPressed]}
        >
          <Text style={styles.statusButtonText}>Practise →</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * One root's collected words as swipeable example cards. The red header
 * holds the root's meanings: tap it to slide every form and its meanings
 * down over the cards.
 */
export default function VocabRootDetail({ group, onBack, weak, insight, onPractice }) {
  const { loading, data } = useRootMeaning(group.root);
  const meaning = group.root ? shortMeaning(data) : null;
  const particle = !group.root;
  const pages = useMemo(() => group.data.map(toCardProps), [group.data]);
  const learnedForms = useMemo(
    () => learnedFormsOf(group.data, data),
    [group.data, data]
  );
  const hasForms = data?.forms?.length > 0 || data?.cloud?.length > 0;
  const canExpand = !particle;
  const headerColor = insight?.status === 'weak' ? COLORS.weak : COLORS.strong;

  const [page, setPage] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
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

  const pageRuleKey = pages[page]?.ruleKey;
  const pageWeakRule =
    pageRuleKey && weak?.structures?.has(pageRuleKey) ? getRuleByKey(pageRuleKey) : null;

  const toggle = useCallback(() => setExpanded((e) => !e), []);
  const collapse = useCallback(() => setExpanded(false), []);

  useEffect(
    () =>
      registerVocabBack(() => {
        if (expanded) collapse();
        else onBack();
      }),
    [expanded, collapse, onBack]
  );

  const onPagerLayout = useCallback((e) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((current) =>
      current.width === width && current.height === height
        ? current
        : { width, height }
    );
  }, []);

  const onMomentumScrollEnd = useCallback(
    (e) => {
      if (!size.width) return;
      setPage(Math.round(e.nativeEvent.contentOffset.x / size.width));
    },
    [size.width]
  );

  const renderItem = useCallback(
    ({ item, index }) => (
      <View style={[styles.page, { width: size.width, height: size.height }]}>
        <ExampleCard
          surahId={item.surahId}
          ayahNo={item.ayahNo}
          words={item.words}
          translations={item.translations}
          ruleKey={item.ruleKey}
          phraseRef={item.phraseRef}
          active={index === page}
          autoPlay={index === page}
          collectVocab={false}
          showRootMeaning={false}
        />
      </View>
    ),
    [size.width, size.height, page]
  );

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
      <Pressable
        onPress={onBack}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Back to all roots"
        style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
      >
        <Text style={styles.backText}>‹ All roots</Text>
      </Pressable>

      <View
        style={styles.body}
        onLayout={(e) => setBodyHeight(e.nativeEvent.layout.height)}
      >
        <View
          style={styles.headerWrap}
          onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        >
          {canExpand ? (
            <Pressable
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
            </Pressable>
          ) : (
            <View style={[styles.strip, styles.stripParticle]}>
              {headerContent}
            </View>
          )}
        </View>

        {particle ? null : (
          <StatusPanel insight={insight} weakRule={pageWeakRule} onPractice={onPractice} />
        )}

        <View style={styles.pager} onLayout={onPagerLayout}>
          {size.width > 0 ? (
            <FlatList
              data={pages}
              keyExtractor={(item) => item.key}
              renderItem={renderItem}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={onMomentumScrollEnd}
              extraData={page}
              getItemLayout={(_, index) => ({
                length: size.width,
                offset: size.width * index,
                index,
              })}
              initialNumToRender={2}
              windowSize={3}
            />
          ) : null}
        </View>

        {pages.length > 1 ? (
          <View style={styles.pagerFooter}>
            {pages.length <= MAX_DOTS ? (
              <View style={styles.dots}>
                {pages.map((p, i) => (
                  <View
                    key={p.key}
                    style={[styles.dot, i === page && styles.dotActive]}
                  />
                ))}
              </View>
            ) : null}
            <Text style={styles.counter}>
              {page + 1} / {pages.length}
            </Text>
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
    opacity: 0.6,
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
    opacity: 0.92,
  },
  stripParticle: {
    backgroundColor: COLORS.surfaceDeep,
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
    color: COLORS.onPrimary,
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
  status: {
    marginBottom: 10,
    padding: 12,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
  statusWeak: {
    backgroundColor: COLORS.weakSoft,
    borderColor: COLORS.weakBorder,
  },
  statusHeadline: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  textWeak: {
    color: COLORS.weak,
  },
  missLine: {
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 20,
  },
  missWord: {
    fontFamily: FONTS.arabic,
    fontSize: 16,
    color: COLORS.weak,
  },
  statusButton: {
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.weak,
  },
  statusButtonText: {
    color: COLORS.onRoot,
    fontSize: 13,
    fontWeight: '800',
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
  panelEmpty: {
    color: COLORS.onRoot,
    fontSize: 13,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 12,
  },
  pager: {
    flex: 1,
  },
  page: {
    paddingHorizontal: 2,
    paddingBottom: 4,
  },
  pagerFooter: {
    alignItems: 'center',
    gap: 6,
    paddingTop: 8,
    paddingBottom: 12,
  },
  dots: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.borderStrong,
  },
  dotActive: {
    backgroundColor: COLORS.root,
    width: 16,
  },
  counter: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
});
