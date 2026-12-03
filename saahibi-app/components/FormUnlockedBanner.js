import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { usePostHog } from 'posthog-react-native';

import { COLORS, FONTS, RADII, SPACING, TEXT } from '../theme';
import Tap from './Tap';
import ArabicWord from './ArabicWord';
import { useVocab } from './VocabContext';

const SPARKLE_COUNT = 6;
const SPARKLE_DISTANCE = 30;
const SHIMMER_WIDTH = 60;
const ARROW_BOX = 14;
const ANCHORED_INSET = -8;

function spaced(root) {
  return [...String(root ?? '')].join(' ');
}

function headline(count) {
  return count > 1 ? `${count} new forms unlocked` : 'New form unlocked';
}

/** "3 of 7 forms of ر ح م" for the first root on the card. */
function progressLine({ root, learned, total }) {
  return `${learned} of ${total} forms of ${spaced(root)}`;
}

function SparkleBurst({ progress }) {
  return (
    <View pointerEvents="none" style={styles.burst}>
      {Array.from({ length: SPARKLE_COUNT }, (_, i) => {
        const angle = (i / SPARKLE_COUNT) * Math.PI * 2 - Math.PI / 2;
        const translateX = progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, Math.cos(angle) * SPARKLE_DISTANCE],
        });
        const translateY = progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, Math.sin(angle) * SPARKLE_DISTANCE],
        });
        const opacity = progress.interpolate({
          inputRange: [0, 0.15, 0.7, 1],
          outputRange: [0, 1, 1, 0],
        });
        const scale = progress.interpolate({
          inputRange: [0, 0.4, 1],
          outputRange: [0.4, 1.1, 0.6],
        });
        return (
          <Animated.Text
            key={i}
            style={[
              styles.sparkle,
              i % 2 === 1 && styles.sparkleSmall,
              { opacity, transform: [{ translateX }, { translateY }, { scale }] },
            ]}
          >
            ✦
          </Animated.Text>
        );
      })}
    </View>
  );
}

function ProgressBar({ before, learned, total, animate }) {
  const fill = useRef(new Animated.Value(animate ? before / total : learned / total)).current;

  useEffect(() => {
    if (!animate) return undefined;
    const anim = Animated.timing(fill, {
      toValue: learned / total,
      duration: 400,
      delay: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [animate, fill, learned, total]);

  return (
    <View style={styles.track}>
      <Animated.View
        style={[
          styles.trackFill,
          { transform: [{ scaleX: fill }], transformOrigin: 'left' },
        ]}
      />
    </View>
  );
}

/**
 * Celebrates forms a lesson card adds to roots the learner already knows.
 * Compact: a gold ribbon over the card's header; tapping it opens the root
 * family. With `arrowX`, it instead floats above its parent and points down
 * at that x (in the parent's coordinates), e.g. the Root meaning button.
 * With `explain`, the first unlock ever, it expands over the whole card front
 * to say what a form is.
 *
 * `unlocks`: `[{ root, form, before, learned, total }]` from
 * `newlyUnlockedForms`.
 */
export default function FormUnlockedBanner({
  unlocks,
  explain = false,
  arrowX = null,
  onOpen,
  onDismiss,
}) {
  const posthog = usePostHog();
  const { reduceMotion } = useVocab();
  const enter = useRef(new Animated.Value(0)).current;
  const sparkles = useRef(new Animated.Value(0)).current;
  const shimmer = useRef(new Animated.Value(0)).current;
  const [ribbonWidth, setRibbonWidth] = useState(0);

  const lead = unlocks[0];
  const title = headline(unlocks.length);
  const formsText = unlocks.map((u) => u.form.arabic).join(' · ');

  useEffect(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    AccessibilityInfo.announceForAccessibility?.(
      `${title}. ${progressLine(lead)}.`
    );
    for (const unlock of unlocks) {
      posthog?.capture('vocab_form_unlocked', {
        root: unlock.root,
        form: unlock.form.arabic,
        learned: unlock.learned,
        total: unlock.total,
        first: explain,
      });
    }
    // Once per banner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      const fade = Animated.timing(enter, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      });
      fade.start();
      return () => fade.stop();
    }
    const anim = Animated.parallel([
      Animated.spring(enter, {
        toValue: 1,
        friction: 5,
        tension: 110,
        useNativeDriver: true,
      }),
      Animated.timing(sparkles, {
        toValue: 1,
        duration: 400,
        delay: 60,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(shimmer, {
        toValue: 1,
        duration: 400,
        delay: 150,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reduceMotion, enter, sparkles, shimmer]);

  const scale = reduceMotion
    ? 1
    : enter.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  const shimmerX = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [-SHIMMER_WIDTH, ribbonWidth + SHIMMER_WIDTH],
  });

  if (explain) {
    return (
      <Animated.View style={[styles.explainRoot, { opacity: enter }]}>
        <Pressable
          style={styles.scrim}
          onPress={onDismiss}
          accessibilityLabel="Dismiss"
        />
        <Animated.View style={[styles.panel, { transform: [{ scale }] }]}>
          <View style={styles.panelBadgeRow}>
            <View>
              <Text style={styles.panelSpark}>✦</Text>
              {!reduceMotion ? <SparkleBurst progress={sparkles} /> : null}
            </View>
            <Text style={styles.kicker}>{title}</Text>
          </View>
          <View style={styles.panelForms}>
            {unlocks.map((u) => (
              <ArabicWord
                key={`${u.form.arabic}-${u.form.transliteration}`}
                text={u.form.arabic}
                root={u.root}
                fontSize={34}
              />
            ))}
          </View>
          <Text style={styles.panelCopy}>
            Words grow from roots. You already know a word from{' '}
            <Text style={styles.panelRoot}>{spaced(lead.root)}</Text>, and this
            is another form of it. Each new form you meet fills in the family.
          </Text>
          <Text style={styles.progressText}>{progressLine(lead)}</Text>
          <ProgressBar {...lead} animate={!reduceMotion} />
          <View style={styles.actions}>
            <Tap
              onPress={onDismiss}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryText}>Got it</Text>
            </Tap>
            <Tap
              onPress={onOpen}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
            >
              <Text style={styles.primaryText}>See the family</Text>
            </Tap>
          </View>
        </Animated.View>
      </Animated.View>
    );
  }

  const anchored = arrowX != null;

  return (
    <Animated.View
      style={[
        styles.ribbonWrap,
        anchored && styles.ribbonWrapAnchored,
        { opacity: enter, transform: [{ scale }] },
      ]}
    >
      <Tap
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${formsText}. ${progressLine(lead)}. See the family.`}
        onLayout={(e) => setRibbonWidth(e.nativeEvent.layout.width)}
        style={({ pressed }) => [styles.ribbon, pressed && styles.pressed]}
      >
        {!reduceMotion ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.shimmer, { transform: [{ translateX: shimmerX }, { skewX: '-20deg' }] }]}
          />
        ) : null}
        <View style={styles.ribbonIcon}>
          <Text style={styles.ribbonSpark}>✦</Text>
        </View>
        <View style={styles.ribbonBody}>
          <View style={styles.ribbonTop}>
            <Text style={styles.kicker} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.ribbonForms} numberOfLines={1}>
              {formsText}
            </Text>
          </View>
          <Text style={styles.ribbonProgress} numberOfLines={1}>
            {progressLine(lead)}
          </Text>
          <ProgressBar {...lead} animate={!reduceMotion} />
        </View>
        <Text style={styles.ribbonChevron}>↺</Text>
      </Tap>
      {anchored ? (
        <View
          pointerEvents="none"
          style={[
            styles.ribbonArrow,
            { left: arrowX - ANCHORED_INSET - ARROW_BOX / 2 },
          ]}
        />
      ) : null}
      {!reduceMotion ? (
        <View pointerEvents="none" style={styles.ribbonBurstAnchor}>
          <SparkleBurst progress={sparkles} />
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ribbonWrap: {
    position: 'absolute',
    top: 10,
    left: 62,
    right: 12,
    zIndex: 5,
    elevation: 6,
    borderRadius: RADII.md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  ribbonWrapAnchored: {
    top: undefined,
    bottom: '100%',
    left: ANCHORED_INSET,
    right: ANCHORED_INSET,
    marginBottom: ARROW_BOX / 2 + 4,
  },
  ribbonArrow: {
    position: 'absolute',
    bottom: -ARROW_BOX / 2 + 1,
    width: ARROW_BOX,
    height: ARROW_BOX,
    backgroundColor: COLORS.accentSoft,
    borderRightWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: COLORS.accent,
    transform: [{ rotate: '45deg' }],
  },
  ribbon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 7,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    overflow: 'hidden',
  },
  shimmer: {
    position: 'absolute',
    top: -10,
    bottom: -10,
    left: 0,
    width: SHIMMER_WIDTH,
    backgroundColor: COLORS.shimmer,
  },
  ribbonIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ribbonSpark: {
    color: COLORS.onAccent,
    fontSize: 16,
    fontWeight: '900',
  },
  ribbonBurstAnchor: {
    position: 'absolute',
    left: 23,
    top: '50%',
  },
  ribbonBody: {
    flex: 1,
    gap: 3,
  },
  ribbonTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ribbonForms: {
    flexShrink: 1,
    fontFamily: FONTS.arabic,
    color: COLORS.rootLetters,
    fontSize: 17,
    lineHeight: 26,
    writingDirection: 'rtl',
  },
  ribbonProgress: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  ribbonChevron: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '800',
  },
  kicker: {
    ...TEXT.kicker,
    color: COLORS.primary,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  track: {
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.accentSoft,
    overflow: 'hidden',
  },
  trackFill: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.accent,
  },
  burst: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  sparkle: {
    position: 'absolute',
    left: -7,
    top: -10,
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: '900',
  },
  sparkleSmall: {
    fontSize: 10,
    left: -5,
    top: -7,
  },
  explainRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10,
    elevation: 10,
    justifyContent: 'center',
    padding: SPACING.md,
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.scrim,
  },
  panel: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
  },
  panelBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  panelSpark: {
    color: COLORS.accent,
    fontSize: 20,
    fontWeight: '900',
  },
  panelForms: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 16,
  },
  panelCopy: {
    color: COLORS.textPrimary,
    fontSize: 15,
    lineHeight: 22,
  },
  panelRoot: {
    fontFamily: FONTS.arabic,
    color: COLORS.rootLetters,
    fontSize: 17,
  },
  progressText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  secondary: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    alignItems: 'center',
  },
  secondaryText: {
    color: COLORS.primary,
    fontSize: 15,
    fontWeight: '800',
  },
  primary: {
    flex: 1.4,
    paddingVertical: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceDeep,
    alignItems: 'center',
  },
  primaryText: {
    ...TEXT.kicker,
    color: COLORS.onPrimary,
    fontSize: 17,
    letterSpacing: 0.8,
  },
  pressed: {
  },
});
