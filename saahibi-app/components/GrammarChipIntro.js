import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { COLORS, RADII, SPACING } from '../theme';
import { fxRound, fxUnlock } from '../utils/quizFx';
import {
  TOTAL_CHIPS,
  useChipIntro,
  useChipIntroActions,
} from './GrammarChipIntroContext';

const ENTER_MS = 220;
const RING_PAD = 6;
const ARROW_SIZE = 14;
const ARROW_BOX = 20;
const SIDE_MARGIN = 16;

const CHIP_COPY = {
  "I'RAAB": {
    name: "I'raab",
    short: 'the ending: Marfu, Mansub or Majrur',
    hello:
      "Meet I'raab! It shows how a word's ending changes with its job in the sentence: Marfu, Mansub or Majrur.",
  },
  JINS: {
    name: 'Jins',
    short: 'masculine or feminine',
    hello:
      'Say hello to Jins! It tells you whether a word is masculine or feminine. One more tool in your grammar kit.',
  },
  ADAD: {
    name: 'Adad',
    short: 'singular, dual or plural',
    hello:
      'Adad just joined the crew! It counts for you: singular, dual or plural. Spotting pairs and groups just got easier.',
  },
  "WUS'AT": {
    name: "Wus'at",
    short: 'definite (the) or indefinite (a)',
    hello:
      "Here comes Wus'at! It tells you whether a word is definite (the) or indefinite (a).",
  },
};

/**
 * Spotlight callout for the grammatical-details chips: a one-time
 * "meet your grammar chips" intro, then a "new chip unlocked" moment for
 * each chip that appears later. An absolute overlay, like VocabIntro.
 */
export default function GrammarChipIntro() {
  const intro = useChipIntro();
  const actions = useChipIntroActions();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const enter = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!intro) return undefined;
    enter.setValue(0);
    pulse.setValue(0);
    const isNew = intro.variant === 'new';
    pop.setValue(isNew ? 0.6 : 1);
    if (isNew) fxUnlock();
    else fxRound();

    const enterAnim = Animated.timing(enter, {
      toValue: 1,
      duration: ENTER_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const popAnim = Animated.spring(pop, {
      toValue: 1,
      friction: 4,
      tension: 120,
      useNativeDriver: true,
    });
    const pulseAnim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    enterAnim.start();
    popAnim.start();
    pulseAnim.start();
    return () => {
      enterAnim.stop();
      popAnim.stop();
      pulseAnim.stop();
    };
  }, [intro, enter, pulse, pop]);

  if (!intro || !actions) return null;
  const { dismissChipIntro } = actions;

  const { anchor, variant, labels, collected } = intro;
  const isNew = variant === 'new';
  const ring = {
    left: anchor.x - RING_PAD,
    top: anchor.y - RING_PAD,
    width: anchor.width + RING_PAD * 2,
    height: anchor.height + RING_PAD * 2,
  };
  const below = anchor.y + anchor.height / 2 < screenHeight / 2;
  const bubblePosition = below
    ? { top: ring.top + ring.height + ARROW_SIZE }
    : { bottom: screenHeight - ring.top + ARROW_SIZE };
  const arrowLeft = Math.min(
    Math.max(anchor.x + anchor.width / 2 - SIDE_MARGIN - ARROW_BOX / 2, 20),
    screenWidth - SIDE_MARGIN * 2 - ARROW_BOX - 20
  );

  const ringScale = Animated.multiply(
    pop,
    pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] })
  );
  const translateY = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [below ? -10 : 10, 0],
  });
  const scale = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });

  const copy = CHIP_COPY[labels[0]];
  const known = labels.filter((l) => CHIP_COPY[l]);

  return (
    <Animated.View style={[styles.root, { opacity: enter }]}>
      <Pressable
        style={styles.backdrop}
        onPress={dismissChipIntro}
        accessibilityLabel="Dismiss"
      />

      <Animated.View
        pointerEvents="none"
        style={[styles.ring, ring, { transform: [{ scale: ringScale }] }]}
      />

      <Animated.View
        style={[
          styles.bubble,
          bubblePosition,
          { transform: [{ translateY }, { scale }] },
        ]}
      >
        {isNew ? (
          <>
            <Text style={styles.kicker}>New chip unlocked!</Text>
            <Text style={styles.copy}>
              {copy?.hello ?? 'A new grammar chip just joined your set.'}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.kicker}>Meet your grammar chips</Text>
            <Text style={styles.copy}>
              These little chips are your grammar cheat code. Each one tells
              you something about the word:
            </Text>
            {known.map((label) => (
              <View key={label} style={styles.listRow}>
                <Text style={styles.listName}>{CHIP_COPY[label].name}</Text>
                <Text style={styles.listShort}>{CHIP_COPY[label].short}</Text>
              </View>
            ))}
            <Text style={[styles.copy, styles.copyAfterList]}>
              Keep an eye on them, because they'll do a lot of the grammar
              analysis for you. More chips unlock as you go!
            </Text>
          </>
        )}

        <View style={styles.footer}>
          <View style={styles.dots}>
            {Array.from({ length: TOTAL_CHIPS }, (_, i) => (
              <View
                key={i}
                style={[styles.dot, i < collected && styles.dotOn]}
              />
            ))}
          </View>
          <Text style={styles.collected}>
            {collected === TOTAL_CHIPS
              ? 'Full set collected!'
              : `${collected} of ${TOTAL_CHIPS} chips collected`}
          </Text>
        </View>

        <Pressable
          onPress={dismissChipIntro}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
        >
          <Text style={styles.primaryText}>
            {isNew ? 'Nice!' : 'Got it'}
          </Text>
        </Pressable>
        <View
          style={[
            styles.arrow,
            below ? styles.arrowTop : styles.arrowBottom,
            { left: arrowLeft },
          ]}
        />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 120,
    elevation: 50,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  ring: {
    position: 'absolute',
    borderRadius: RADII.sm + RING_PAD,
    borderWidth: 2.5,
    borderColor: COLORS.accent,
    backgroundColor: 'rgba(246, 236, 212, 0.18)',
  },
  bubble: {
    position: 'absolute',
    left: SIDE_MARGIN,
    right: SIDE_MARGIN,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 8,
  },
  arrow: {
    position: 'absolute',
    width: ARROW_BOX,
    height: ARROW_BOX,
    backgroundColor: COLORS.surface,
    transform: [{ rotate: '45deg' }],
  },
  arrowTop: {
    top: -ARROW_BOX / 2,
  },
  arrowBottom: {
    bottom: -ARROW_BOX / 2,
  },
  kicker: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: SPACING.sm,
  },
  copy: {
    color: COLORS.textPrimary,
    fontSize: 16,
    lineHeight: 23,
    marginBottom: SPACING.sm,
  },
  copyAfterList: {
    marginTop: SPACING.sm,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingVertical: 3,
  },
  listName: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '800',
    minWidth: 56,
  },
  listShort: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: SPACING.md,
  },
  dots: {
    flexDirection: 'row',
    gap: 5,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.border,
  },
  dotOn: {
    backgroundColor: COLORS.accent,
  },
  collected: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  primary: {
    paddingVertical: 13,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceDeep,
    alignItems: 'center',
  },
  primaryText: {
    color: COLORS.onPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.85,
  },
});
