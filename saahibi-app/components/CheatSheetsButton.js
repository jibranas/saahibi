import { StyleSheet, Text, View } from 'react-native';

import { COLORS, RADII, TEXT } from '../theme';
import Tap from './Tap';

/**
 * Footer companion button that opens the cheat-card picker. A glass pill with
 * a small tilted page icon so it reads as "pull out a reference card".
 * `compact` stacks the icon over a short label to sit beside the Vocab button.
 */
export default function CheatSheetsButton({ onPress, compact = false }) {
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Open cheat cards"
      style={[styles.button, compact && styles.buttonCompact]}
    >
      <View style={[styles.pageIcon, compact && styles.pageIconCompact]}>
        <View style={styles.pageLine} />
        <View style={styles.pageLine} />
        <View style={[styles.pageLine, styles.pageLineShort]} />
      </View>
      <Text
        style={[styles.label, compact && styles.labelCompact]}
        numberOfLines={1}
      >
        {compact ? 'Sheets' : 'Cheat cards'}
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  buttonCompact: {
    flex: 1,
    flexDirection: 'column',
    gap: 3,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: RADII.lg,
  },
  pageIcon: {
    width: 15,
    height: 19,
    borderWidth: 1.6,
    borderColor: COLORS.textPrimary,
    borderRadius: 2,
    paddingTop: 4,
    paddingHorizontal: 2.5,
    gap: 2.5,
    transform: [{ rotate: '-4deg' }],
  },
  pageIconCompact: {
    height: 18,
    width: 14,
    paddingTop: 3.5,
  },
  pageLine: {
    height: 1.4,
    borderRadius: 1,
    backgroundColor: COLORS.textPrimary,
    opacity: 0.85,
  },
  pageLineShort: {
    width: '55%',
  },
  label: {
    ...TEXT.kicker,
    color: COLORS.textPrimary,
    fontSize: 14,
    letterSpacing: 0.6,
    flexShrink: 1,
  },
  labelCompact: {
    fontSize: 12,
  },
});
