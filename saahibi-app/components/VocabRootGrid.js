import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, LayoutAnimation, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS, RADII } from '../theme';
import Tap from './Tap';
import { WEAKNESS_TYPES } from '../utils/progress';
import { shortMeaning, useRootMeaning } from '../utils/useRootMeaning';
import { ARABIC_LETTERS, buildGridRows, cleanGloss, learnedFormsOf } from '../utils/vocab';
import LetterIndex from './LetterIndex';
import QuranProgress from './QuranProgress';
import { MasteryFilterEmpty, MasterySummary } from './WeakAreas';
import { OpenBookIcon } from './VocabButton';

const HEADER_HEIGHT = 44;
const ROW_HEIGHT = 72;
const INDEX_GUTTER = 30;
const ROW_PAD = 12;
const TILE_WIDTH = 72;
const TILE_HEIGHT = 48;

/**
 * Root letters with no-break spaces: Android measures the Arabic font a hair
 * narrow and would otherwise wrap the last letter onto a clipped second line.
 */
export function spacedRoot(root) {
  return [...String(root ?? '').replace(/\s/g, '')].join('\u00A0');
}

/**
 * Distinct words of a root the learner has collected, out of the root's
 * distinct words in the Quran. Falls back to the collected count while the
 * root's forms are unknown (particles, or the meaning hasn't loaded).
 */
export function rootProgress(group, rootData) {
  const total = rootData?.forms?.length ?? 0;
  if (!group.root || total === 0) return { learned: group.data.length, total: null };
  const learned = learnedFormsOf(group.data, rootData).size;
  return { learned: Math.min(Math.max(learned, 1), total), total };
}

export function rootProgressLabel({ learned, total }, { suffix = '' } = {}) {
  if (total == null) return `${learned} ${learned === 1 ? 'word' : 'words'}${suffix}`;
  return `${learned} / ${total} words${suffix}`;
}

export function groupHasNew(group, sessionKeys) {
  return group.data.some((entry) => sessionKeys?.has(entry.key));
}

/**
 * One root as a contacts-style row: a small tile of the letters on the right
 * (green, red when weak), transliteration and meaning in the middle, count
 * and chevron left.
 */
const RootRow = memo(function RootRow({
  group,
  isNew,
  insight,
  isFirst,
  isLast,
  onPress,
}) {
  const { data } = useRootMeaning(group.root);
  const particle = !group.root;
  // Some roots have no meaning entry yet; the collected word's own gloss
  // still tells the learner what they met.
  const meaning =
    (group.root ? shortMeaning(data) : null) ??
    cleanGloss(group.data.find((e) => e.gloss)?.gloss) ??
    null;
  const sample = particle ? group.data[0]?.text : null;
  const progress = rootProgress(group, data);
  const details = [
    particle ? null : data?.transliteration || null,
    rootProgressLabel(progress),
  ].filter(Boolean);
  const weak = !particle && insight?.status === 'weak';

  return (
    <Tap
      onPress={() => onPress(group.key)}
      accessibilityRole="button"
      accessibilityLabel={`${particle ? group.title : `Root ${group.root}`}, ${meaning ?? ''}, ${weak ? 'needs practice, ' : ''}${rootProgressLabel(progress, { suffix: ' learned' })}`}
      style={({ pressed }) => [
        styles.row,
        isFirst && styles.rowFirst,
        isLast && styles.rowLast,
        pressed && styles.rowPressed,
      ]}
    >
      {!isFirst ? <View style={styles.separator} /> : null}
      <View style={styles.chevron} />
      <View style={styles.middle}>
        <Text
          style={[styles.meaning, !meaning && !particle && styles.meaningMissing]}
          numberOfLines={1}
        >
          {particle ? group.title : meaning ?? 'Meaning coming soon'}
        </Text>
        <Text style={styles.details} numberOfLines={1}>
          {details.join('  ·  ')}
        </Text>
      </View>
      <View
        style={[
          styles.tile,
          particle ? styles.tileParticle : weak ? styles.tileWeak : styles.tileOk,
        ]}
      >
        <Text
          style={[
            styles.tileLetters,
            particle
              ? styles.tileLettersParticle
              : weak
                ? styles.tileLettersWeak
                : styles.tileLettersOk,
          ]}
          numberOfLines={1}
        >
          {particle ? sample : spacedRoot(group.root)}
        </Text>
        {isNew ? <View style={styles.newDot} /> : null}
      </View>
    </Tap>
  );
});

function EmptyState() {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <OpenBookIcon size={1.6} />
      </View>
      <Text style={styles.emptyTitle}>Your vocabulary starts here</Text>
      <Text style={styles.emptyBody}>
        Every word you meet on an example card is collected here, grouped by
        its root, so you can see families of words grow as you learn.
      </Text>
    </View>
  );
}

/**
 * Phone-book list of roots in Arabic alphabetical order, one per row,
 * grouped under each letter, with a letter strip for jumping.
 */
export default function VocabRootGrid({
  groups,
  sessionKeys,
  onOpenGroup,
  mastery,
  insights,
  filter,
  onFilterChange,
  onOpenLesson,
}) {
  const listRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  const counts = useMemo(() => {
    const out = { all: groups.length, weak: 0, meaning: 0, form: 0, rule: 0 };
    for (const g of groups) {
      const insight = g.root ? insights?.[g.root] : null;
      if (insight?.status !== 'weak') continue;
      out.weak += 1;
      for (const type of WEAKNESS_TYPES) {
        if (insight.categories?.has(type)) out[type] += 1;
      }
    }
    return out;
  }, [groups, insights]);

  const shown = useMemo(
    () =>
      filter === 'all'
        ? groups
        : WEAKNESS_TYPES.includes(filter)
          ? groups.filter((g) => g.root && insights?.[g.root]?.categories?.has(filter))
          : groups.filter((g) => g.root && insights?.[g.root]?.status === filter),
    [groups, insights, filter]
  );

  const onFilter = useCallback((next) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    onFilterChange((current) => {
      if (current !== next || next === 'all') return next;
      return WEAKNESS_TYPES.includes(next) ? 'weak' : 'all';
    });
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [onFilterChange]);

  const { rows, letterOffsets } = useMemo(
    () =>
      buildGridRows(shown, {
        headerHeight: HEADER_HEIGHT,
        rowHeight: ROW_HEIGHT,
        columns: 1,
      }),
    [shown]
  );
  const available = useMemo(
    () => new Set(Object.keys(letterOffsets)),
    [letterOffsets]
  );

  const totalWords = groups.reduce((n, g) => n + g.data.length, 0);
  const rootCount = groups.filter((g) => g.root).length;

  const onSelectLetter = useCallback(
    (letter) => {
      const offset = letterOffsets[letter];
      if (offset == null) return;
      listRef.current?.scrollToOffset({
        offset: headerHeight + offset,
        animated: false,
      });
    },
    [letterOffsets, headerHeight]
  );

  const getItemLayout = useCallback(
    (data, index) => ({
      length: data[index].height,
      offset: headerHeight + data[index].offset,
      index,
    }),
    [headerHeight]
  );

  const renderItem = useCallback(
    ({ item }) => {
      if (item.type === 'header') {
        return (
          <View style={styles.letterHeader}>
            {item.letter ? (
              <View style={styles.letterBadge}>
                <Text style={styles.letterBadgeText}>{item.letter}</Text>
              </View>
            ) : (
              <Text style={styles.tailHeaderText}>Without a root</Text>
            )}
          </View>
        );
      }
      const group = item.groups[0];
      return (
        <RootRow
          group={group}
          isNew={groupHasNew(group, sessionKeys)}
          insight={group.root ? insights?.[group.root] : null}
          isFirst={item.isFirst}
          isLast={item.isLast}
          onPress={onOpenGroup}
        />
      );
    },
    [sessionKeys, onOpenGroup, insights]
  );

  if (groups.length === 0) return <EmptyState />;

  return (
    <View style={styles.wrap}>
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        extraData={[sessionKeys, insights, filter]}
        ListEmptyComponent={<MasteryFilterEmpty filter={filter} />}
        ListHeaderComponent={
          <View
            onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
          >
            <QuranProgress words={totalWords} roots={rootCount} />
            <MasterySummary
              mastery={mastery}
              counts={counts}
              filter={filter}
              onFilter={onFilter}
              onOpenLesson={onOpenLesson}
            />
          </View>
        }
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        initialNumToRender={16}
        windowSize={9}
      />
      <LetterIndex
        style={styles.index}
        letters={ARABIC_LETTERS}
        available={available}
        onSelect={onSelectLetter}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
  },
  content: {
    paddingLeft: 4,
    paddingRight: INDEX_GUTTER,
    paddingBottom: 24,
  },
  index: {
    position: 'absolute',
    right: 0,
    top: 24,
    bottom: 12,
  },
  letterHeader: {
    height: HEADER_HEIGHT,
    flexDirection: 'row-reverse',
    alignItems: 'flex-end',
    paddingHorizontal: 4,
    paddingBottom: 8,
  },
  letterBadge: {
    minWidth: 30,
    height: 30,
    paddingHorizontal: 6,
    borderRadius: 15,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letterBadgeText: {
    fontFamily: FONTS.arabic,
    color: COLORS.primary,
    fontSize: 17,
    lineHeight: 30,
    includeFontPadding: false,
  },
  tailHeaderText: {
    color: COLORS.textMuted,
    fontSize: 12,
    letterSpacing: 0.3,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: ROW_PAD,
    backgroundColor: COLORS.surface,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  rowFirst: {
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowLast: {
    borderBottomLeftRadius: RADII.lg,
    borderBottomRightRadius: RADII.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowPressed: {
    backgroundColor: COLORS.surfaceAlt,
  },
  // Inset like iOS lists: starts beside the tile, runs to the far edge.
  separator: {
    position: 'absolute',
    top: 0,
    left: ROW_PAD,
    right: ROW_PAD + TILE_WIDTH + 12,
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
  },
  chevron: {
    width: 7,
    height: 7,
    marginLeft: 4,
    borderLeftWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: COLORS.borderStrong,
    transform: [{ rotate: '45deg' }],
  },
  middle: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 3,
  },
  meaning: {
    color: COLORS.textPrimary,
    fontSize: 16,
  },
  meaningMissing: {
    color: COLORS.textMuted,
    fontStyle: 'italic',
    fontSize: 14,
  },
  details: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontStyle: 'italic',
  },
  tile: {
    width: TILE_WIDTH,
    height: TILE_HEIGHT,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  tileParticle: {
    backgroundColor: COLORS.primarySoft,
  },
  tileLetters: {
    fontFamily: FONTS.arabic,
    color: COLORS.textSecondary,
    fontSize: 21,
    lineHeight: 40,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  tileLettersParticle: {
    color: COLORS.particle,
  },
  newDot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: COLORS.surface,
  },
  tileWeak: {
    backgroundColor: COLORS.weakSoft,
    borderColor: COLORS.weakBorder,
  },
  tileOk: {
    backgroundColor: COLORS.strongSoft,
    borderColor: COLORS.strongBorder,
  },
  tileLettersWeak: {
    color: COLORS.weak,
  },
  tileLettersOk: {
    color: COLORS.strong,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
    gap: 10,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  emptyTitle: {
    color: COLORS.primary,
    fontSize: 18,
    textAlign: 'center',
  },
  emptyBody: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
