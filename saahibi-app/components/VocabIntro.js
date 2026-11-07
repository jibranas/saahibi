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
import { useVocab, useVocabActions } from './VocabContext';

const ENTER_MS = 220;
const RING_PAD = 6;
const ARROW_SIZE = 14;
const ARROW_BOX = 20;
const SIDE_MARGIN = 16;

/**
 * One-time callout shown after the first word lands in the Vocab button:
 * dims the lesson, rings the button, and explains what the list is.
 * An absolute overlay (not a Modal) so the cheat-sheet viewer stays the only
 * native Modal in the app.
 */
export default function VocabIntro({ onOpenVocab }) {
  const { intro } = useVocab();
  const { dismissIntro } = useVocabActions();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const enter = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!intro) return undefined;
    enter.setValue(0);
    pulse.setValue(0);
    const enterAnim = Animated.timing(enter, {
      toValue: 1,
      duration: ENTER_MS,
      easing: Easing.out(Easing.cubic),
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
    pulseAnim.start();
    return () => {
      enterAnim.stop();
      pulseAnim.stop();
    };
  }, [intro, enter, pulse]);

  if (!intro) return null;

  const { anchor } = intro;
  const ring = {
    left: anchor.x - RING_PAD,
    top: anchor.y - RING_PAD,
    width: anchor.width + RING_PAD * 2,
    height: anchor.height + RING_PAD * 2,
  };
  const bubbleBottom = screenHeight - ring.top + ARROW_SIZE;
  const arrowLeft = Math.min(
    Math.max(anchor.x + anchor.width / 2 - SIDE_MARGIN - ARROW_BOX / 2, 20),
    screenWidth - SIDE_MARGIN * 2 - ARROW_BOX - 20
  );

  const ringScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.06],
  });
  const translateY = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [10, 0],
  });
  const scale = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });

  const openVocab = () => {
    dismissIntro();
    onOpenVocab?.();
  };

  return (
    <Animated.View style={[styles.root, { opacity: enter }]}>
      <Pressable
        style={styles.backdrop}
        onPress={dismissIntro}
        accessibilityLabel="Dismiss"
      />

      <Animated.View
        style={[styles.ring, ring, { transform: [{ scale: ringScale }] }]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={openVocab}
          accessibilityRole="button"
          accessibilityLabel="Open vocabulary"
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.bubble,
          { bottom: bubbleBottom, transform: [{ translateY }, { scale }] },
        ]}
      >
        <Text style={styles.kicker}>Your vocab</Text>
        <Text style={styles.copy}>
          That word just went into your vocab list. Every new word you meet
          from here on is collected for you, grouped by its root, so you can
          watch word families grow. Tap Vocab anytime to review them.
        </Text>
        <View style={styles.actions}>
          <Pressable
            onPress={dismissIntro}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.secondary,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.secondaryText}>Got it</Text>
          </Pressable>
          <Pressable
            onPress={openVocab}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          >
            <Text style={styles.primaryText}>See my vocab</Text>
          </Pressable>
        </View>
        <View style={[styles.arrow, { left: arrowLeft }]} />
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
    borderRadius: RADII.md + RING_PAD,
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
    bottom: -ARROW_BOX / 2,
    width: ARROW_BOX,
    height: ARROW_BOX,
    backgroundColor: COLORS.surface,
    transform: [{ rotate: '45deg' }],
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
    marginBottom: SPACING.md,
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  secondary: {
    flex: 1,
    paddingVertical: 13,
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
