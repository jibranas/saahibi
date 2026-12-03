import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS } from '../theme';
import { formId } from '../utils/formMatch';

const MIN_SHARE = 0.62;
const FILL_DURATION = 300;
const PEEL_PAUSE = 150;
const PEEL_DURATION = 300;

function cleanGloss(text) {
  return String(text ?? '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function rowsFromForms(forms, learnedForms, currentForms, unlockedForms) {
  return forms
    .map((form) => {
      const id = formId(form);
      const learned = Boolean(learnedForms?.size && learnedForms.has(id));
      const current = Boolean(currentForms?.size && currentForms.has(id));
      const hidden = !learned && !current;
      return {
        key: `${form.arabic}-${form.transliteration}`,
        arabic: form.arabic ?? '',
        meaning: (form.meanings ?? []).join('; '),
        count: Number(form.count) || 0,
        current,
        hidden,
        unlocked: !hidden && Boolean(unlockedForms?.size && unlockedForms.has(id)),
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

/**
 * Tape over a just-unlocked form that peels away once its bar has filled and
 * `ready` is set, so it never peels while scrolled out of view.
 */
function PeelingTape({ delay, ready }) {
  const peel = useRef(new Animated.Value(0)).current;
  const mountedAt = useRef(Date.now()).current;

  useEffect(() => {
    if (!ready) return undefined;
    peel.setValue(0);
    const anim = Animated.timing(peel, {
      toValue: 1,
      duration: PEEL_DURATION,
      delay: Math.max(PEEL_PAUSE, delay - (Date.now() - mountedAt)),
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [peel, delay, ready, mountedAt]);

  const rotate = peel.interpolate({
    inputRange: [0, 1],
    outputRange: ['-2deg', '-28deg'],
  });
  const translateX = peel.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 80],
  });
  const translateY = peel.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -24],
  });
  const opacity = peel.interpolate({
    inputRange: [0, 0.6, 1],
    outputRange: [1, 1, 0],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.peelTape,
        { opacity, transform: [{ translateX }, { translateY }, { rotate }] },
      ]}
    >
      <UnlockTape />
    </Animated.View>
  );
}

function Bar({ row, share, progress, peelDelay, peelReady, unlockedRef }) {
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
      ref={row.unlocked ? unlockedRef : undefined}
      collapsable={false}
      style={[
        styles.slot,
        row.current && styles.slotCurrent,
        row.unlocked && styles.slotUnlocked,
        { width: `${share * 100}%` },
      ]}
      accessibilityLabel={
        row.hidden
          ? `Locked form, unlocks when you learn it, used ${row.count} times in the Quran`
          : `${row.arabic} ${row.meaning}, used ${row.count} times in the Quran${row.unlocked ? ', newly unlocked' : row.current ? ', this word' : ''}`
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
          {row.unlocked ? (
            <PeelingTape delay={peelDelay} ready={peelReady} />
          ) : null}
        </View>
        <View style={styles.countCol}>
          <Text style={styles.count}>{row.count}×</Text>
          {row.unlocked ? (
            <Text style={styles.unlockedTag}>✦ new</Text>
          ) : row.current ? (
            <Text style={styles.current}>this word</Text>
          ) : null}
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
 * count stay visible. Forms in `unlockedForms` (just unlocked by this card)
 * start taped and peel open once their bar fills and `peelReady` is set;
 * `unlockedRef` receives their bar views so a parent can scroll to them.
 */
export default function MeaningBars({
  forms,
  cloud,
  learnedForms,
  currentForms,
  unlockedForms,
  peelReady = true,
  unlockedRef,
}) {
  const byForm = forms?.length > 0;
  const rows = useMemo(
    () =>
      byForm
        ? rowsFromForms(forms, learnedForms, currentForms, unlockedForms)
        : rowsFromCloud(cloud),
    [byForm, forms, cloud, learnedForms, currentForms, unlockedForms]
  );
  const progress = useMemo(
    () => rows.map(() => new Animated.Value(0)),
    [rows]
  );
  const stagger = progress.length > 0 ? Math.min(70, 700 / progress.length) : 0;

  useEffect(() => {
    if (progress.length === 0) return undefined;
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
  }, [progress, stagger]);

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
          peelDelay={index * stagger + FILL_DURATION + PEEL_PAUSE}
          peelReady={peelReady}
          unlockedRef={unlockedRef}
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
  slotUnlocked: {
    borderWidth: 2.5,
    borderColor: COLORS.accent,
  },
  peelTape: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    left: -8,
    right: -4,
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  unlockedTag: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '900',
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
    color: COLORS.paperInkSecondary,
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
