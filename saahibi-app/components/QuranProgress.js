import { StyleSheet, Text, View } from 'react-native';

import { COLORS, RADII } from '../theme';
import { formatCount, formatPercent, useQuranStats } from '../utils/quranStats';

/** Smallest visible fill, so the first few words still show on the bar. */
const MIN_FILL = 0.015;

function ProgressBar({ label, value, total }) {
  const ratio = total ? Math.min(1, value / total) : 0;
  const fill = ratio > 0 ? Math.max(ratio, MIN_FILL) : 0;
  return (
    <View
      style={styles.track}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label}: ${value} of ${total}`}
      accessibilityValue={{ min: 0, max: total || 0, now: value }}
    >
      <View style={[styles.fill, { width: `${fill * 100}%` }]} />
      <View style={styles.barText}>
        <Text style={styles.barLabel} numberOfLines={1}>
          {label}
          <Text style={styles.barCount}>
            {'  '}
            {formatCount(value)}
            <Text style={styles.barTotal}> / {total ? formatCount(total) : '—'}</Text>
          </Text>
        </Text>
        <Text style={styles.barPercent}>
          {total ? formatPercent(value, total) : '—'}
        </Text>
      </View>
    </View>
  );
}

/** Two full-width bars: distinct words and roots learned out of the whole Quran. */
export default function QuranProgress({ words, roots }) {
  const stats = useQuranStats();
  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={styles.title}>Your Quran progress</Text>
        <Text style={styles.subtitle}>distinct words & roots</Text>
      </View>
      <ProgressBar label="Words" value={words} total={stats?.distinctWords} />
      <ProgressBar label="Roots" value={roots} total={stats?.roots} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    gap: 8,
    padding: 14,
    marginBottom: 8,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  title: {
    color: COLORS.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  track: {
    height: 34,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceAlt,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: COLORS.strongBorder,
    borderRightWidth: 3,
    borderRightColor: COLORS.strong,
  },
  barText: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  barLabel: {
    flexShrink: 1,
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  barCount: {
    color: COLORS.textPrimary,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  barTotal: {
    color: COLORS.textSecondary,
    fontWeight: '400',
  },
  barPercent: {
    marginLeft: 8,
    color: COLORS.strong,
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
