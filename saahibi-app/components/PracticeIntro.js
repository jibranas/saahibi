import { StyleSheet, Text, View } from 'react-native';

import { COLORS, RADII, SPACING, TEXT } from '../theme';
import Tap from './Tap';

/** One-time explanation shown over Practice the first time it is opened. */
export default function PracticeIntro({ onDismiss }) {
  return (
    <View style={styles.backdrop}>
      <View style={styles.card}>
        <Text style={styles.kicker}>Practice</Text>
        <Text style={styles.copy}>
          This is your practice space. Use it to fix your weak spots and to test yourself on
          everything you've learned so far.
        </Text>
        <Tap
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Got it"
          style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
        >
          <Text style={styles.ctaText}>Got it</Text>
        </Tap>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
    elevation: 40,
    backgroundColor: COLORS.scrim,
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  kicker: {
    ...TEXT.kicker,
    color: COLORS.accent,
    fontSize: 13,
    letterSpacing: 1,
    marginBottom: SPACING.sm,
  },
  copy: {
    color: COLORS.textPrimary,
    fontSize: 16,
    lineHeight: 23,
    marginBottom: SPACING.md,
  },
  cta: {
    backgroundColor: COLORS.surfaceDeep,
    borderRadius: RADII.pill,
    paddingVertical: 14,
    alignItems: 'center',
  },
  ctaPressed: {
  },
  ctaText: {
    ...TEXT.kicker,
    color: COLORS.onPrimary,
    fontSize: 18,
    letterSpacing: 0.8,
  },
});
