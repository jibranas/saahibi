import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS, RADII, TEXT } from '../theme';
import { cleanGloss } from '../utils/vocab';
import ArabicWord from './ArabicWord';
import { Section } from './ReportParts';
import { spacedRoot } from './VocabRootGrid';

const COLUMNS = 3;
const START_DELAY_MS = 400;
const TOTAL_MS = 3000;
const MIN_GAP_MS = 180;
const MAX_GAP_MS = 450;
const SPRING = { toValue: 1, friction: 7, tension: 80, useNativeDriver: true };

function tileGloss(gloss) {
  if (gloss && typeof gloss === 'object') {
    return cleanGloss(gloss.en ?? Object.values(gloss).find(Boolean));
  }
  return cleanGloss(gloss);
}

function chunk(list, size) {
  const rows = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}

function revealStyle(value) {
  return {
    opacity: value,
    transform: [
      { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
      { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
    ],
  };
}

function WordTile({ word, value }) {
  const gloss = tileGloss(word.gloss);
  return (
    <Animated.View
      style={[styles.tile, revealStyle(value)]}
      accessible
      accessibilityLabel={`${word.text}${gloss ? `, ${gloss}` : ''}`}
    >
      <ArabicWord
        text={word.text}
        root={word.root}
        partOfSpeech={word.partOfSpeech}
        fontSize={24}
        style={styles.tileArabic}
      />
      {gloss ? (
        <Text style={styles.tileGloss} numberOfLines={2}>
          {gloss}
        </Text>
      ) : null}
    </Animated.View>
  );
}

function TileGrid({ words, values }) {
  return (
    <View style={styles.grid}>
      {chunk(words, COLUMNS).map((row) => (
        <View key={row[0].key} style={styles.row}>
          {row.map((word) => (
            <WordTile key={word.key} word={word} value={values.get(word.key)} />
          ))}
          {Array.from({ length: COLUMNS - row.length }, (_, i) => (
            <View key={`spacer-${i}`} style={styles.spacer} />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * The words a learner collected, appearing one by one on their own. Pass
 * `words` for a flat grid or `groups` (`[{ key, root, title, words }]`) to
 * show each root's letters above its words. The header count climbs as each
 * word lands; with `reduceMotion` everything shows at once.
 */
export default function NewWordsReveal({ title, words, groups, reduceMotion }) {
  // Headers and words share one reveal sequence, in display order.
  const sequence = useMemo(() => {
    if (groups) {
      return groups.flatMap((group) => [
        { key: `group:${group.key}`, header: true },
        ...group.words.map((word) => ({ key: word.key })),
      ]);
    }
    return (words ?? []).map((word) => ({ key: word.key }));
  }, [words, groups]);
  const wordCount = sequence.filter((item) => !item.header).length;

  const valuesRef = useRef(new Map());
  const values = valuesRef.current;
  for (const item of sequence) {
    if (!values.has(item.key)) values.set(item.key, new Animated.Value(reduceMotion ? 1 : 0));
  }
  const [shown, setShown] = useState(reduceMotion ? wordCount : 0);
  const ready = sequence.length > 0;

  useEffect(() => {
    if (!ready) return undefined;
    if (reduceMotion) {
      for (const item of sequence) values.get(item.key).setValue(1);
      setShown(wordCount);
      return undefined;
    }
    const gap = Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, TOTAL_MS / sequence.length));
    const animation = Animated.sequence([
      Animated.delay(START_DELAY_MS),
      Animated.stagger(
        gap,
        sequence.map((item) => Animated.spring(values.get(item.key), SPRING))
      ),
    ]);
    animation.start();
    const timers = [];
    let count = 0;
    sequence.forEach((item, i) => {
      if (item.header) return;
      count += 1;
      const next = count;
      timers.push(setTimeout(() => setShown(next), START_DELAY_MS + i * gap));
    });
    return () => {
      animation.stop();
      timers.forEach(clearTimeout);
    };
    // Plays once, as soon as there are words; the list doesn't change while the report is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  if (wordCount === 0) return null;

  return (
    <Section>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.count}>
          {shown} {shown === 1 ? 'word' : 'words'}
        </Text>
      </View>
      {groups ? (
        groups.map((group) => (
          <View key={group.key} style={styles.group}>
            <Animated.View style={revealStyle(values.get(`group:${group.key}`))}>
              {group.root ? (
                <Text style={styles.root}>{spacedRoot(group.root)}</Text>
              ) : (
                <Text style={styles.groupTitle}>{group.title}</Text>
              )}
            </Animated.View>
            <TileGrid words={group.words} values={values} />
          </View>
        ))
      ) : (
        <TileGrid words={words} values={values} />
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  title: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 1,
  },
  count: {
    color: COLORS.strong,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  group: {
    gap: 6,
  },
  root: {
    color: COLORS.primary,
    fontFamily: FONTS.arabic,
    fontSize: 20,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  groupTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  grid: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  spacer: {
    flex: 1,
  },
  tile: {
    flex: 1,
    minHeight: 88,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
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
});
