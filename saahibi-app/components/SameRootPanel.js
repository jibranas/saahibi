import { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS, RADII } from '../theme';
import { fxRound } from '../utils/quizFx';

const LINES = [
  'Same family, different job.',
  'One root, many faces.',
  'Same letters, fresh meaning.',
  'The family keeps growing.',
  'Spot the shared letters?',
];

function rootLetters(root) {
  return Array.from(String(root ?? '').replace(/\s/g, ''));
}

/**
 * "Same root, new form!" — pairs an earlier-lesson word with a word of the
 * same root the learner already knows. Springs in (with a sound) the first
 * time its card becomes active.
 */
export default function SameRootPanel({ root, known, fresh, active }) {
  const anim = useRef(new Animated.Value(0)).current;
  const playedRef = useRef(false);
  const line = useMemo(() => LINES[Math.floor(Math.random() * LINES.length)], []);
  const letters = rootLetters(root);

  useEffect(() => {
    if (!active || playedRef.current) return;
    playedRef.current = true;
    fxRound();
    Animated.spring(anim, {
      toValue: 1,
      friction: 6,
      tension: 90,
      useNativeDriver: true,
    }).start();
  }, [active, anim]);

  return (
    <Animated.View
      accessible
      accessibilityLabel={`Same root, new form. You know ${known.text}. Now meet ${fresh.text}.`}
      style={[
        styles.panel,
        {
          opacity: anim,
          transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
        },
      ]}
    >
      <Text style={styles.title}>Same root, new form!</Text>
      {letters.length > 0 ? (
        <View style={styles.letters}>
          {letters.map((letter, i) => (
            <View key={`${letter}-${i}`} style={styles.letterChip}>
              <Text style={styles.letter}>{letter}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.pair}>
        <View style={styles.side}>
          <Text style={styles.sideLabel}>You know</Text>
          <Text style={styles.word}>{known.text}</Text>
          {known.gloss ? (
            <Text style={styles.gloss} numberOfLines={1}>
              {known.gloss}
            </Text>
          ) : null}
        </View>
        <Text style={styles.arrow}>→</Text>
        <View style={styles.side}>
          <Text style={styles.sideLabel}>Now meet</Text>
          <Text style={[styles.word, styles.wordFresh]}>{fresh.text}</Text>
          {fresh.gloss ? (
            <Text style={styles.gloss} numberOfLines={1}>
              {fresh.gloss}
            </Text>
          ) : null}
        </View>
      </View>
      <Text style={styles.line}>{line}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginTop: 10,
    marginHorizontal: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accent,
    alignItems: 'center',
  },
  title: {
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  letters: {
    flexDirection: 'row-reverse',
    gap: 6,
    marginTop: 8,
  },
  letterChip: {
    minWidth: 32,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.rootSoft,
    alignItems: 'center',
  },
  letter: {
    fontFamily: FONTS.arabic,
    fontSize: 22,
    color: COLORS.rootLetters,
  },
  pair: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    gap: 10,
  },
  side: {
    flex: 1,
    alignItems: 'center',
  },
  sideLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  word: {
    fontFamily: FONTS.arabic,
    fontSize: 26,
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  wordFresh: {
    color: COLORS.primary,
  },
  gloss: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  arrow: {
    color: COLORS.accent,
    fontSize: 20,
    fontWeight: '800',
  },
  line: {
    marginTop: 8,
    color: COLORS.textSecondary,
    fontSize: 13,
    fontStyle: 'italic',
  },
});
