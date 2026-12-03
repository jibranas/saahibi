import { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS } from '../theme';

const BUBBLE_SIZE = 56;
const STRIP_PAD = 4;

function nearestAvailable(index, letters, available) {
  if (available.has(letters[index])) return letters[index];
  for (let d = 1; d < letters.length; d++) {
    const below = letters[index + d];
    if (below && available.has(below)) return below;
    const above = letters[index - d];
    if (above && available.has(above)) return above;
  }
  return null;
}

/**
 * Phone-book style letter strip. Tap or drag along it to jump; letters with
 * nothing filed under them are dimmed and snap to the closest one that has.
 */
export default function LetterIndex({ letters, available, onSelect, style }) {
  const stripRef = useRef(null);
  const frameRef = useRef({ top: 0, height: 0 });
  const lastRef = useRef(null);
  const [active, setActive] = useState(null);
  const [touching, setTouching] = useState(false);

  // Kept in refs so the PanResponder (created once) sees fresh values.
  const latest = useRef({ letters, available, onSelect });
  latest.current = { letters, available, onSelect };

  const measure = () => {
    stripRef.current?.measureInWindow((x, y, width, height) => {
      frameRef.current = { top: y, height };
    });
  };

  const responder = useMemo(() => {
    const pick = (pageY) => {
      const { letters: ls, available: av, onSelect: select } = latest.current;
      const top = frameRef.current.top + STRIP_PAD;
      const height = frameRef.current.height - STRIP_PAD * 2;
      if (height <= 0 || ls.length === 0) return;
      const raw = Math.floor(((pageY - top) / height) * ls.length);
      const index = Math.min(Math.max(raw, 0), ls.length - 1);
      const letter = nearestAvailable(index, ls, av);
      if (!letter || letter === lastRef.current) return;
      lastRef.current = letter;
      setActive(letter);
      select(letter);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { pageY } = e.nativeEvent;
        lastRef.current = null;
        setTouching(true);
        // Re-measure: the strip may have moved (e.g. the sheet sliding in).
        stripRef.current?.measureInWindow((x, y, width, height) => {
          frameRef.current = { top: y, height };
          pick(pageY);
        });
      },
      onPanResponderMove: (e) => pick(e.nativeEvent.pageY),
      onPanResponderRelease: () => setTouching(false),
      onPanResponderTerminate: () => setTouching(false),
    });
  }, []);

  const activeIndex = active ? letters.indexOf(active) : -1;
  const slot =
    (frameRef.current.height - STRIP_PAD * 2) / Math.max(letters.length, 1);

  return (
    <View style={[styles.wrap, style]} pointerEvents="box-none">
      {touching && active && activeIndex >= 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.bubble,
            {
              top: STRIP_PAD + activeIndex * slot + slot / 2 - BUBBLE_SIZE / 2,
            },
          ]}
        >
          <Text style={styles.bubbleText}>{active}</Text>
        </View>
      ) : null}
      <View
        ref={stripRef}
        collapsable={false}
        onLayout={measure}
        style={[styles.strip, touching && styles.stripTouching]}
        accessibilityRole="adjustable"
        accessibilityLabel="Jump to letter"
        {...responder.panHandlers}
      >
        {letters.map((letter) => {
          const has = available.has(letter);
          return (
            <View key={letter} style={styles.slot} pointerEvents="none">
              <Text
                style={[
                  styles.letter,
                  !has && styles.letterEmpty,
                  touching && letter === active && styles.letterActive,
                ]}
              >
                {letter}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  strip: {
    width: 22,
    paddingVertical: STRIP_PAD,
    borderRadius: 11,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  stripTouching: {
    backgroundColor: COLORS.primarySoft,
    borderColor: COLORS.primarySoft,
  },
  slot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: {
    fontFamily: FONTS.arabic,
    color: COLORS.primary,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  letterEmpty: {
    color: COLORS.textMuted,
    opacity: 0.45,
  },
  letterActive: {
    color: COLORS.primary,
    transform: [{ scale: 1.35 }],
  },
  bubble: {
    position: 'absolute',
    right: 34,
    width: BUBBLE_SIZE,
    height: BUBBLE_SIZE,
    borderRadius: BUBBLE_SIZE / 2,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  bubbleText: {
    fontFamily: FONTS.arabic,
    color: COLORS.onPrimary,
    fontSize: 28,
    lineHeight: 50,
  },
});
