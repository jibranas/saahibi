import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS, RADII } from '../theme';
import { useVocab, useVocabActions } from './VocabContext';

export function OpenBookIcon({ color = COLORS.primary, size = 1 }) {
  return (
    <View style={[styles.book, { transform: [{ scale: size }] }]}>
      <View style={[styles.bookPage, styles.bookPageLeft, { borderColor: color }]}>
        <View style={[styles.bookLine, { backgroundColor: color }]} />
        <View style={[styles.bookLine, styles.bookLineShort, { backgroundColor: color }]} />
      </View>
      <View style={[styles.bookPage, styles.bookPageRight, { borderColor: color }]}>
        <View style={[styles.bookLine, { backgroundColor: color }]} />
        <View style={[styles.bookLine, styles.bookLineShort, { backgroundColor: color }]} />
      </View>
    </View>
  );
}

/**
 * Makes a view the landing spot for words flying off example cards while it
 * is mounted. Attach `anchorRef` to the icon; each arrival bounces `bounce`,
 * flashes `glow` and floats the "+1" (`plusStyle`).
 */
export function useVocabLanding() {
  const { registerTarget } = useVocabActions();
  const anchorRef = useRef(null);
  const bounce = useRef(new Animated.Value(1)).current;
  const plus = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;

  const onLand = useCallback(() => {
    bounce.stopAnimation();
    bounce.setValue(1.14);
    Animated.spring(bounce, {
      toValue: 1,
      friction: 4,
      tension: 160,
      useNativeDriver: true,
    }).start();

    plus.stopAnimation();
    plus.setValue(0);
    Animated.timing(plus, {
      toValue: 1,
      duration: 750,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    glow.stopAnimation();
    glow.setValue(1);
    Animated.timing(glow, {
      toValue: 0,
      duration: 600,
      useNativeDriver: true,
    }).start();
  }, [bounce, plus, glow]);

  const target = useMemo(() => ({ ref: anchorRef, onLand }), [onLand]);
  useEffect(() => registerTarget(target), [registerTarget, target]);

  const plusTranslate = plus.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -30],
  });
  const plusOpacity = plus.interpolate({
    inputRange: [0, 0.1, 0.7, 1],
    outputRange: [0, 1, 1, 0],
  });
  const plusStyle = { opacity: plusOpacity, transform: [{ translateY: plusTranslate }] };

  return { anchorRef, bounce, glow, plusStyle };
}

/** Small "+1" that floats up when a word lands. */
export function PlusOne({ style }) {
  return (
    <Animated.Text pointerEvents="none" style={[styles.plus, style]}>
      +1
    </Animated.Text>
  );
}

/** Count badge for collected words. */
export function VocabCountBadge({ count, style }) {
  if (!(count > 0)) return null;
  return (
    <View style={[styles.badge, style]} pointerEvents="none">
      <Text style={styles.badgeText}>{count}</Text>
    </View>
  );
}

/**
 * Footer button that opens the vocab sheet. While mounted it is the landing
 * spot for words flying off example cards: each arrival bumps the count,
 * bounces the button and floats a "+1" above it.
 */
export default function VocabButton({ onPress }) {
  const { landedCount } = useVocab();
  const { anchorRef, bounce, glow, plusStyle } = useVocabLanding();

  return (
    <Animated.View style={[styles.wrap, { transform: [{ scale: bounce }] }]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Open vocabulary, ${landedCount} words`}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Animated.View
          pointerEvents="none"
          style={[styles.glow, { opacity: glow }]}
        />
        <View ref={anchorRef} collapsable={false} style={styles.iconAnchor}>
          <OpenBookIcon />
        </View>
        <Text style={styles.label} numberOfLines={1}>
          Vocab
        </Text>
      </Pressable>
      <VocabCountBadge count={landedCount} />
      <PlusOne style={plusStyle} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
  },
  button: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: RADII.md,
    backgroundColor: COLORS.paper,
    borderWidth: 1,
    borderColor: COLORS.paperEdge,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 1, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
  glow: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.accentSoft,
  },
  iconAnchor: {
    height: 20,
    justifyContent: 'center',
  },
  label: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  badge: {
    position: 'absolute',
    top: -7,
    right: -5,
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: COLORS.accent,
    borderWidth: 1.5,
    borderColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  badgeText: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '800',
  },
  plus: {
    position: 'absolute',
    top: -6,
    alignSelf: 'center',
    color: COLORS.accent,
    fontSize: 15,
    fontWeight: '900',
  },
  book: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  bookPage: {
    width: 10,
    height: 15,
    borderWidth: 1.6,
    paddingTop: 4,
    paddingHorizontal: 2,
    gap: 2.2,
    backgroundColor: COLORS.paperHighlight,
  },
  bookPageLeft: {
    borderTopLeftRadius: 3,
    borderBottomLeftRadius: 2,
    transform: [{ skewY: '8deg' }],
  },
  bookPageRight: {
    marginLeft: -1.6,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 2,
    transform: [{ skewY: '-8deg' }],
  },
  bookLine: {
    height: 1.3,
    borderRadius: 1,
    opacity: 0.85,
  },
  bookLineShort: {
    width: '65%',
  },
});
