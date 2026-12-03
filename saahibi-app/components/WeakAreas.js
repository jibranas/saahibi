import { StyleSheet, Text, View } from 'react-native';

import { getRuleByKey } from '../data/rules';
import { COLORS, FONTS, RADII, TEXT } from '../theme';
import Tap from './Tap';
import {
  categoryMisses,
  grammarLesson,
  missText,
  rootInsight,
  skillToClear,
  topConfusion,
  WEAKNESS_DEFINITION,
  WEAKNESS_LABEL,
  WEAKNESS_TYPES,
  weakAreas,
} from '../utils/progress';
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
 * Each row carries its `category` (grammar, form meaning or root meaning);
 * grammar rows also carry the `lesson` that teaches them.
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
        type: 'rule',
        category: WEAKNESS_LABEL.rule,
        label,
        text: `${mixUp}${lastOn(tally)} · ${clearText(tally)}`,
        lesson: grammarLesson(tally?.lessonKey, dimension),
      };
    }),
    ...weak.structures.map((ruleKey) => {
      const tally = mastery?.structures?.[ruleKey];
      return {
        key: `structure-${ruleKey}`,
        kind: 'structure',
        type: 'form',
        category: WEAKNESS_LABEL.form,
        label: getRuleByKey(ruleKey)?.simpleTitle ?? ruleKey,
        text: `Missed ${times(tally?.wrong ?? 0)}${lastOn(tally)} · ${clearText(tally)}`,
        lesson: null,
      };
    }),
  ];
  if (withRoots) {
    for (const root of weak.roots) {
      const meaningMiss = mastery?.rootDetail?.[root]?.misses?.find((m) => m.type === 'meaning');
      rows.push({
        key: `root-${root}`,
        kind: 'root',
        type: 'meaning',
        category: WEAKNESS_LABEL.meaning,
        label: root,
        text: missText(meaningMiss, { labeled: false }) ?? rootInsight(mastery, root).line,
        lesson: null,
      });
    }
  }
  return rows;
}

/**
 * The lesson behind a grammar weakness: its number and technical name
 * (English and Arabic). Tappable when `onOpenLesson` is given.
 */
export function LessonLink({ lesson, onOpenLesson, style }) {
  if (!lesson) return null;
  const content = (
    <>
      <Text style={styles.lessonNumber}>
        {lesson.number ? `Lesson ${lesson.number}` : 'Lesson'}
      </Text>
      <Text style={[styles.lessonText, onOpenLesson && styles.lessonTextLink]}>
        {lesson.title ?? lesson.simpleTitle}
        {lesson.titleArabic ? (
          <Text style={styles.lessonArabic}>{`  ${lesson.titleArabic}`}</Text>
        ) : null}
        {onOpenLesson ? '  →' : ''}
      </Text>
    </>
  );
  if (!onOpenLesson) return <View style={[styles.lesson, style]}>{content}</View>;
  return (
    <Tap
      onPress={() => onOpenLesson(lesson.key)}
      accessibilityRole="link"
      accessibilityLabel={`Open lesson ${lesson.number ?? ''} ${lesson.title ?? lesson.simpleTitle}`}
      hitSlop={6}
      style={({ pressed }) => [styles.lesson, style, pressed && styles.pressed]}
    >
      {content}
    </Tap>
  );
}

/** What the learner answered next to the right answer. */
export function AnswerPair({ chosen, correct, style }) {
  if (!chosen && !correct) return null;
  return (
    <View style={[styles.pair, style]}>
      <View style={[styles.answer, styles.answerWrong]}>
        <Text style={[styles.answerLabel, styles.answerLabelWrong]}>You answered</Text>
        <Text style={styles.answerText}>{chosen ?? '—'}</Text>
      </View>
      <View style={[styles.answer, styles.answerRight]}>
        <Text style={[styles.answerLabel, styles.answerLabelRight]}>Correct</Text>
        <Text style={styles.answerText}>{correct ?? '—'}</Text>
      </View>
    </View>
  );
}

/** Lessons to review for the open grammar misses and weak rules, one per lesson. */
function grammarLessons(mastery) {
  const lessons = [
    ...categoryMisses(mastery, 'rule').map((miss) => grammarLesson(miss.lessonKey, miss.dimension)),
    ...weakAreaRows(mastery)
      .filter((row) => row.type === 'rule')
      .map((row) => row.lesson),
  ].filter(Boolean);
  return lessons.filter((lesson, i) => lessons.findIndex((l) => l.key === lesson.key) === i);
}

/** What the filtered root list holds under each weakness category. */
const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const WEAKNESS_LIST_INFO = {
  meaning: `Roots you struggle to recall the meaning of: ${lowerFirst(WEAKNESS_DEFINITION.meaning)}`,
  form: `Roots whose word forms you struggle to recognize: ${lowerFirst(WEAKNESS_DEFINITION.form)}`,
  rule: `Roots where you miss the grammar: ${lowerFirst(WEAKNESS_DEFINITION.rule)}`,
};

/**
 * Shown when a weakness category is picked: what the list holds and,
 * for grammar, the lessons to review. The answers themselves sit on each
 * word's card in the root page.
 */
export function WeaknessCard({ type, count, mastery, onOpenLesson }) {
  const lessons = type === 'rule' && count > 0 ? grammarLessons(mastery) : [];
  return (
    <View style={styles.card}>
      <Text style={styles.cardInfo}>{WEAKNESS_LIST_INFO[type]}</Text>
      {count === 0 ? <Text style={styles.cardClear}>Nothing to fix here.</Text> : null}
      {lessons.length > 0 ? (
        <View style={styles.cardLessons}>
          <Text style={styles.cardLessonsTitle}>Review</Text>
          {lessons.map((lesson) => (
            <LessonLink key={lesson.key} lesson={lesson} onOpenLesson={onOpenLesson} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function CategoryTile({ type, count, active, onPress }) {
  const empty = count === 0;
  return (
    <Tap
      onPress={() => onPress(type)}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${WEAKNESS_LABEL[type]}, ${count} weak`}
      style={({ pressed }) => [
        styles.tile,
        empty && styles.tileEmpty,
        active && styles.tileActive,
        pressed && styles.tilePressed,
      ]}
    >
      <Text style={[styles.tileCount, empty && styles.tileCountEmpty, active && styles.tileTextActive]}>
        {count}
      </Text>
      <View style={styles.tileLabelRow}>
        <Text
          style={[styles.tileLabel, active && styles.tileTextActive]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {WEAKNESS_LABEL[type]}
        </Text>
        <Text style={[styles.tileChevron, active && styles.tileTextActive]}>›</Text>
      </View>
    </Tap>
  );
}

/** Weak areas as a list, for the Practice results screen. */
export function WeakAreasList({ mastery, limit = 12, onOpenLesson }) {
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
            <Text style={styles.category}>{row.category}</Text>
            <Text style={[styles.listLabel, row.kind === 'root' && styles.arabic]}>
              {row.label}
            </Text>
            <Text style={styles.listText}>{row.text}</Text>
            <LessonLink lesson={row.lesson} onOpenLesson={onOpenLesson} />
          </View>
        </View>
      ))}
    </View>
  );
}

export const MASTERY_FILTERS = ['all', 'weak', ...WEAKNESS_TYPES];

function FilterChip({ id, label, count, active, onPress }) {
  const dot = id === 'weak' ? styles.dotWeak : null;
  return (
    <Tap
      onPress={() => onPress(id)}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label}, ${count}`}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      {dot ? <View style={[styles.dot, dot]} /> : null}
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{label}</Text>
      <View style={[styles.chipBadge, active && styles.chipBadgeActive]}>
        <Text style={[styles.chipCount, active && styles.chipCountActive]}>{count}</Text>
      </View>
    </Tap>
  );
}

/**
 * Top of the Vocab root list: an All / Weak toggle. Under Weak, three tiles
 * split the weak roots into Root meaning, Word form and Grammar; picking one
 * explains what that filtered list holds.
 */
export function MasterySummary({ mastery, counts, filter, onFilter, onOpenLesson }) {
  const category = WEAKNESS_TYPES.includes(filter) ? filter : null;
  const weakView = filter === 'weak' || category != null;
  return (
    <View style={styles.summary}>
      <View style={styles.segment}>
        <FilterChip id="all" label="All" count={counts.all} active={filter === 'all'} onPress={onFilter} />
        <FilterChip id="weak" label="Weak" count={counts.weak} active={weakView} onPress={onFilter} />
      </View>

      {weakView ? (
        <>
          <View style={styles.tiles}>
            {WEAKNESS_TYPES.map((type) => (
              <CategoryTile
                key={type}
                type={type}
                count={counts[type] ?? 0}
                active={category === type}
                onPress={onFilter}
              />
            ))}
          </View>
          {category ? (
            <WeaknessCard
              type={category}
              count={counts[category] ?? 0}
              mastery={mastery}
              onOpenLesson={onOpenLesson}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const EMPTY_COPY = {
  weak: { title: 'No weak roots', body: 'Nice work. Roots you miss in a quiz turn red here.' },
  meaning: { title: 'No Root meaning weak spots', body: 'Nice work. You know what these roots mean.' },
  form: { title: 'No Word form weak spots', body: 'Nice work. You read these word forms right.' },
  rule: { title: 'No Grammar weak spots', body: 'Nice work. Your grammar answers are on track.' },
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
  category: {
    ...TEXT.kicker,
    color: COLORS.weak,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  lesson: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  lessonNumber: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  pair: {
    flexDirection: 'row',
    gap: 8,
  },
  answer: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 2,
  },
  answerWrong: {
    backgroundColor: COLORS.weakSoft,
    borderColor: COLORS.weakBorder,
  },
  answerRight: {
    backgroundColor: COLORS.strongSoft,
    borderColor: COLORS.strongBorder,
  },
  answerLabel: {
    ...TEXT.kicker,
    fontSize: 12,
    letterSpacing: 0.4,
  },
  answerLabelWrong: {
    color: COLORS.weak,
  },
  answerLabelRight: {
    color: COLORS.strong,
  },
  answerText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  tiles: {
    flexDirection: 'row',
    gap: 8,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: COLORS.weakSoft,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    borderColor: COLORS.weakBorder,
    borderBottomColor: COLORS.weak,
    gap: 2,
  },
  tileEmpty: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderBottomColor: COLORS.borderStrong,
  },
  tileActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
    borderBottomColor: COLORS.nightDeep,
  },
  tilePressed: {
    marginTop: 2.5,
    borderBottomWidth: 1.5,
  },
  tileLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tileChevron: {
    color: COLORS.textSecondary,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 18,
  },
  tileCount: {
    ...TEXT.title,
    color: COLORS.weak,
    fontSize: 22,
    fontVariant: ['tabular-nums'],
  },
  tileCountEmpty: {
    color: COLORS.textSecondary,
  },
  tileLabel: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  tileTextActive: {
    color: COLORS.onPrimary,
  },
  card: {
    gap: 8,
    padding: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceAlt,
  },
  cardInfo: {
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 19,
  },
  cardClear: {
    color: COLORS.strong,
    fontSize: 13,
    fontWeight: '700',
  },
  cardLessons: {
    gap: 4,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  cardLessonsTitle: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  lessonText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
  },
  lessonTextLink: {
    color: COLORS.primary,
    fontWeight: '700',
  },
  lessonArabic: {
    fontFamily: FONTS.arabic,
    fontSize: 15,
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
  segment: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceAlt,
  },
  chip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 9,
    borderRadius: RADII.pill,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
  },
  chipLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  chipLabelActive: {
    color: COLORS.onPrimary,
  },
  chipBadge: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  chipBadgeActive: {
    backgroundColor: COLORS.nightSurface,
  },
  chipCount: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  chipCountActive: {
    color: COLORS.nightText,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotWeak: {
    backgroundColor: COLORS.weak,
  },
  pressed: {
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
