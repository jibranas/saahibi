import { StyleSheet, View } from 'react-native';

import { COLORS } from '../theme';

/** A small padlock drawn with views (no icon font in the app). */
export default function LockIcon({ color = COLORS.textMuted, size = 16 }) {
  const bodyHeight = size * 0.6;
  const shackle = size * 0.55;
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }}>
      <View
        style={[
          styles.shackle,
          {
            width: shackle,
            height: shackle,
            borderColor: color,
            borderRadius: shackle / 2,
            borderWidth: Math.max(1.5, size * 0.11),
          },
        ]}
      />
      <View
        style={[
          styles.body,
          {
            width: size * 0.8,
            height: bodyHeight,
            backgroundColor: color,
            borderRadius: size * 0.12,
          },
        ]}
      />
    </View>
  );
}

/** A check mark in a circle, for completed lessons. */
export function DoneIcon({ color = COLORS.accent, size = 18 }) {
  return (
    <View
      style={[
        styles.done,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
      ]}
    >
      <View
        style={[
          styles.tick,
          {
            width: size * 0.5,
            height: size * 0.28,
            borderColor: COLORS.surface,
            borderLeftWidth: 2,
            borderBottomWidth: 2,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shackle: {
    position: 'absolute',
    top: 0,
    borderBottomColor: 'transparent',
  },
  body: {
    position: 'absolute',
    bottom: 0,
  },
  done: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: {
    transform: [{ rotate: '-45deg' }, { translateY: -1 }],
  },
});
