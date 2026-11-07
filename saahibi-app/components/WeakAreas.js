import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getRuleByKey } from '../data/rules';
import { COLORS, FONTS, RADII } from '../theme';
import { rootInsight, skillToClear, topConfusion, weakAreas } from '../utils/progress';
import { DIMENSION_LABELS } from '../utils/quizQuestions';

function times(n) {
  return n === 1 ? 'once' : `${n} times`;
}

function lastOn(tally) {
  return tally?.missWord ? `, last on ${tally.missWord}` : '';
}

function clearText(tally) {
  const left = skillToClear(tally);
  return `${left} more right on any word to clear`;
}

/**
 * Weak rules and structures as readable sentences, rules first: a rule
 * names the learner's most frequent mix-up ("you mix up Mansub and Majrur").
 * Pass `withRoots` to add one row per weak root.
 */
export function weakAreaRows(mastery, { withRoots = false } = {}) {
  const weak = weakAreas(mastery);
  const rows = [
    ...weak.rules.map((dimension) => {
      const tally = mastery?.rules?.[dimension];
      const confusion = topConfusion(tally);
      const label = DIMENSION_LABELS[dimension] ?? dimension;
      const count = confusion ? tally.confused[`${confusion[0]}>${confusion[1]}`] : tally?.wrong ?? 0;
      const mixUp = confusion
        ? `You mix up ${confusion[0]} and ${confusion[1]} (${times(count)})`
        : `Missed ${times(tally?.wrong ?? 0)}`;
      return {
        key: `rule-${dimension}`,
        kind: 'rule',
        label,
        text: `${mixUp}${lastOn(tally)} · ${clearText(tally)}`,
      };
    }),
    ...weak.structures.map((ruleKey) => {
      const tally = mastery?.structures?.[ruleKey];
      return {
        key: `structure-${ruleKey}`,
        kind: 'structure',
        label: getRuleByKey(ruleKey)?.simpleTitle ?? ruleKey,
        text: `Word form missed ${times(tally?.wrong ?? 0)}${lastOn(tally)} · ${clearText(tally)}`,
      };
    }),
  ];
  if (withRoots) {
    for (const root of weak.roots) {
      rows.push({
        key: `root-${root}`,
        kind: 'root',
        label: root,
        text: rootInsight(mastery, root).line,
      });
    }
  }
  return rows;
}

/** Weak areas as a list, for the Practice results screen. */
export function WeakAreasList({ mastery, limit = 12 }) {
  const rows = weakAreaRows(mastery, { withRoots: true });
  if (rows.length === 0) {
    return <Text style={styles.allGood}>No weak areas right now. Nice work.</Text>;
  }
  return (
    <View style={styles.list}>
      {rows.slice(0, limit).map((row) => (
        <View key={row.key} style={styles.listRow}>
          <View style={styles.listDot} />
          <View style={styles.listBody}>
            <Text style={[styles.listLabel, row.kind === 'root' && styles.arabic]}>
              {row.label}
            </Text>
            <Text style={styles.listText}>{row.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

export const MASTERY_FILTERS = ['all', 'weak'];

function FilterChip({ id, label, count, active, onPress }) {
  const dot = id === 'weak' ? styles.dotWeak : null;
  return (
    <Pressable
      onPress={() => onPress(id)}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label}, ${count}`}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      {dot ? <View style={[styles.dot, dot]} /> : null}
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{label}</Text>
      <Text style={[styles.chipCount, active && styles.chipLabelActive]}>{count}</Text>
    </Pressable>
  );
}

/**
 * Top of the Vocab root list: All / Weak filter chips, the weak
 * spots that aren't tied to one root, and a way into Practice.
 */
export function MasterySummary({ mastery, counts, filter, onFilter, onPractice }) {
  const rows = weakAreaRows(mastery);
  const hasWeak = rows.length > 0 || counts.weak > 0;
  return (
    <View style={styles.summary}>
      <View style={styles.chips}>
        <FilterChip id="all" label="All" count={counts.all} active={filter === 'all'} onPress={onFilter} />
        <FilterChip id="weak" label="Weak" count={counts.weak} active={filter === 'weak'} onPress={onFilter} />
      </View>

      {rows.length > 0 ? (
        <View style={styles.spots}>
          {rows.slice(0, 3).map((row) => (
            <View key={row.key} style={styles.spot}>
              <View style={[styles.dot, styles.dotWeak, styles.spotDot]} />
              <Text style={styles.spotText}>
                <Text style={styles.spotLabel}>{row.label}: </Text>
                {row.text}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {hasWeak && onPractice ? (
        <Pressable
          onPress={onPractice}
          accessibilityRole="button"
          style={({ pressed }) => [styles.practise, pressed && styles.pressed]}
        >
          <Text style={styles.practiseText}>Practise weak spots →</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const EMPTY_COPY = {
  weak: { title: 'No weak roots', body: 'Nice work. Roots you miss in a quiz turn red here.' },
};

export function MasteryFilterEmpty({ filter }) {
  const copy = EMPTY_COPY[filter];
  if (!copy) return null;
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{copy.title}</Text>
      <Text style={styles.emptyBody}>{copy.body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  allGood: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  list: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  listDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
    backgroundColor: COLORS.weak,
  },
  listBody: {
    flex: 1,
    gap: 2,
  },
  listLabel: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  arabic: {
    fontFamily: FONTS.arabic,
    fontSize: 20,
    color: COLORS.weak,
  },
  listText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  summary: {
    marginTop: 8,
    marginBottom: 6,
    padding: 12,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    gap: 10,
  },
  chips: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceAlt,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
  },
  chipLabel: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  chipCount: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  chipLabelActive: {
    color: COLORS.onPrimary,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotWeak: {
    backgroundColor: COLORS.weak,
  },
  spots: {
    gap: 6,
  },
  spot: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  spotDot: {
    marginTop: 5,
  },
  spotText: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  spotLabel: {
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  practise: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.weakSoft,
  },
  practiseText: {
    color: COLORS.weak,
    fontSize: 13,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.8,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 24,
    gap: 6,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  emptyBody: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
});
