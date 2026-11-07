import { useEffect, useMemo } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS } from '../theme';
import { formId } from '../utils/formMatch';

const MIN_SHARE = 0.62;
const FILL_DURATION = 560;

function cleanGloss(text) {
  return String(text ?? '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function rowsFromForms(forms, learnedForms, currentForms) {
  return forms
    .map((form) => {
      const id = formId(form);
      const learned = Boolean(learnedForms?.size && learnedForms.has(id));
      const current = Boolean(currentForms?.size && currentForms.has(id));
      return {
        key: `${form.arabic}-${form.transliteration}`,
        arabic: form.arabic ?? '',
        meaning: (form.meanings ?? []).join(', '),
        count: Number(form.count) || 0,
        current,
        hidden: !learned && !current,
      };
    })
    .filter((row) => row.count > 0 && (row.arabic || row.meaning))
    .sort((a, b) => b.count - a.count);
}

/** Older servers only send the per-gloss cloud. */
function rowsFromCloud(cloud) {
  const byLabel = new Map();
  for (const item of cloud ?? []) {
    const label = cleanGloss(item?.text);
    const count = Number(item?.count) || 0;
    if (!label || count <= 0) continue;
    byLabel.set(label, Math.max(byLabel.get(label) ?? 0, count));
  }
  return [...byLabel.entries()]
    .map(([label, count]) => ({ key: label, arabic: '', meaning: label, count }))
    .sort((a, b) => b.count - a.count);
}

/** Full width for the most used form; rarer ones stay wide enough to read. */
function visualShare(count, maxCount) {
  const ratio = maxCount > 0 ? count / maxCount : 1;
  return MIN_SHARE + (1 - MIN_SHARE) * ratio;
}

/** A strip of masking tape covering a form the learner has not collected yet. */
function UnlockTape() {
  return (
    <View style={styles.tape}>
      <Text style={styles.tapeText}>Unlocks when you learn it</Text>
    </View>
  );
}

function Bar({ row, share, progress }) {
  const scaleX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });
  const opacity = progress.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [0, 0, 1],
    extrapolate: 'clamp',
  });

  return (
    <View
      style={[
        styles.slot,
        row.current && styles.slotCurrent,
        { width: `${share * 100}%` },
      ]}
      accessibilityLabel={
        row.hidden
          ? `Locked form, unlocks when you learn it, used ${row.count} times in the Quran`
          : `${row.arabic} ${row.meaning}, used ${row.count} times in the Quran${row.current ? ', this word' : ''}`
      }
    >
      <View style={styles.track} />
      <Animated.View
        style={[
          styles.fill,
          row.hidden && styles.fillHidden,
          { transform: [{ scaleX }], transformOrigin: 'left' },
        ]}
      />
      <Animated.View style={[styles.content, { opacity }]}>
        <View style={styles.text}>
          {row.hidden ? (
            <UnlockTape />
          ) : (
            <>
              {row.arabic ? (
                <View style={styles.arabicLine}>
                  <Text style={styles.arabic}>{row.arabic}</Text>
                </View>
              ) : null}
              {row.meaning ? (
                <Text style={styles.meaning}>{row.meaning}</Text>
              ) : null}
            </>
          )}
        </View>
        <View style={styles.countCol}>
          <Text style={styles.count}>{row.count}×</Text>
          {row.current ? <Text style={styles.current}>this word</Text> : null}
        </View>
      </Animated.View>
    </View>
  );
}

/**
 * A root's word forms as thick bars, most used first. Each bar holds the
 * form, its meanings, and how many times that form is used in the Quran.
 * Only forms in `learnedForms` (ids of forms the learner has collected) or
 * `currentForms` (the forms on the card being looked at) show their Arabic
 * and meaning. Locked forms are covered by tape; the frequency bar and
 * count stay visible.
 */
export default function MeaningBars({ forms, cloud, learnedForms, currentForms }) {
  const byForm = forms?.length > 0;
  const rows = useMemo(
    () =>
      byForm
        ? rowsFromForms(forms, learnedForms, currentForms)
        : rowsFromCloud(cloud),
    [byForm, forms, cloud, learnedForms, currentForms]
  );
  const progress = useMemo(
    () => rows.map(() => new Animated.Value(0)),
    [rows]
  );

  useEffect(() => {
    if (progress.length === 0) return undefined;
    const stagger = Math.min(70, 700 / progress.length);
    const animation = Animated.stagger(
      stagger,
      progress.map((value) =>
        Animated.timing(value, {
          toValue: 1,
          duration: FILL_DURATION,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        })
      )
    );
    animation.start();
    return () => animation.stop();
  }, [progress]);

  if (rows.length === 0) return null;

  const maxCount = rows[0].count;

  return (
    <View style={styles.list}>
      <Text style={styles.legend}>
        {byForm
          ? 'Bars show how often each form is used in the Quran.'
          : 'The number shows how many times each meaning is used in the Quran'}
      </Text>
      {rows.map((row, index) => (
        <Bar
          key={row.key}
          row={row}
          share={visualShare(row.count, maxCount)}
          progress={progress[index]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 8,
  },
  legend: {
    marginBottom: 4,
    color: COLORS.onRoot,
    opacity: 0.85,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  slot: {
    minHeight: 46,
    borderRadius: 20,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  slotCurrent: {
    borderWidth: 2,
    borderColor: COLORS.rootLetters,
  },
  track: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.onRoot,
    opacity: 0.22,
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.surface,
  },
  fillHidden: {
    opacity: 0.55,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  arabic: {
    fontFamily: FONTS.arabic,
    color: COLORS.rootLetters,
    fontSize: 20,
    lineHeight: 34,
    textAlign: 'left',
  },
  meaning: {
    color: COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  arabicLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tape: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexShrink: 1,
    marginVertical: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    backgroundColor: COLORS.paper,
    borderWidth: 1,
    borderColor: COLORS.paperEdge,
    borderRadius: 2,
    transform: [{ rotate: '-2deg' }],
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 2,
    elevation: 2,
  },
  tapeText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 16,
    fontStyle: 'italic',
    fontWeight: '700',
  },
  countCol: {
    flexShrink: 0,
    alignItems: 'flex-end',
  },
  current: {
    color: COLORS.rootLetters,
    fontSize: 11,
    fontWeight: '800',
  },
  count: {
    flexShrink: 0,
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
