import { useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS, RADII, TEXT } from '../theme';
import Tap from './Tap';
import { WEAKNESS_DEFINITION, WEAKNESS_LABEL, WEAKNESS_TYPES } from '../utils/progress';
import { DIMENSION_LABELS } from '../utils/quizQuestions';

export function percent(accuracy) {
  return accuracy == null ? '—' : `${Math.round(accuracy * 100)}%`;
}

/** Big centered "complete" banner for the lesson and chapter reports. */
export function ReportBanner({ eyebrow, headline, simpleTitle, title, titleArabic }) {
  return (
    <View style={styles.banner}>
      <View style={styles.check}>
        <Text style={styles.checkGlyph}>✓</Text>
      </View>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <Text style={styles.headline}>{headline}</Text>
      <Text style={styles.simpleTitle}>{simpleTitle}</Text>
      {title || titleArabic ? (
        <Text style={styles.technical}>
          {title}
          {titleArabic ? <Text style={styles.technicalArabic}>{`  ${titleArabic}`}</Text> : null}
        </Text>
      ) : null}
    </View>
  );
}

/** One number with a label underneath. `highlight` fills it green. */
export function StatTile({ value, label, sub, highlight }) {
  return (
    <View style={[styles.tile, highlight && styles.tileHighlight]}>
      <Text style={[styles.tileValue, highlight && styles.tileTextHighlight]}>{value}</Text>
      <Text style={[styles.tileLabel, highlight && styles.tileTextHighlight]}>{label}</Text>
      {sub ? (
        <Text style={[styles.tileSub, highlight && styles.tileTextHighlight]}>{sub}</Text>
      ) : null}
    </View>
  );
}

export function StatRow({ children }) {
  return <View style={styles.statRow}>{children}</View>;
}

/** A slim bar: green for right answers, red for missed. */
export function ScoreBar({ right, total }) {
  if (!total) return <View style={[styles.bar, styles.barEmpty]} />;
  return (
    <View style={styles.bar}>
      <View style={[styles.barRight, { flex: right }]} />
      <View style={[styles.barMissed, { flex: total - right }]} />
    </View>
  );
}

/**
 * One answered question: the word, the question, and what the learner chose.
 * A miss shows the choice next to the right answer; a hit just the answer.
 * `answer` is `{ arabic, context, prompt, dimension, chosen, correct, right,
 * lessonNumber? }`.
 */
function AnswerDetail({ answer }) {
  const dimension = answer.dimension ? DIMENSION_LABELS[answer.dimension] ?? null : null;
  return (
    <View style={styles.miss}>
      <View style={styles.missHead}>
        <Text style={styles.missArabic}>{answer.arabic}</Text>
        {dimension || answer.lessonNumber ? (
          <View style={styles.missTags}>
            {dimension ? <Text style={styles.missTag}>{dimension}</Text> : null}
            {answer.lessonNumber ? (
              <Text style={styles.missLesson}>Lesson {answer.lessonNumber}</Text>
            ) : null}
          </View>
        ) : null}
      </View>
      {answer.context ? <Text style={styles.missContext}>{answer.context}</Text> : null}
      {answer.prompt ? <Text style={styles.missPrompt}>{answer.prompt}</Text> : null}
      {answer.right ? (
        <Text style={styles.missAnswers}>
          <Text style={styles.missCorrect}>✓ {answer.correct ?? '—'}</Text>
        </Text>
      ) : (
        <Text style={styles.missAnswers}>
          <Text style={styles.missChosen}>✕ {answer.chosen ?? '—'}</Text>
          <Text style={styles.missArrow}>{'   →   '}</Text>
          <Text style={styles.missCorrect}>✓ {answer.correct ?? '—'}</Text>
        </Text>
      )}
    </View>
  );
}

function InfoButton({ label, open, onPress }) {
  return (
    <Tap
      onPress={onPress}
      hitSlop={10}
      haptic={false}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`What ${label} means`}
      style={[styles.info, open && styles.infoOpen]}
    >
      <Text style={[styles.infoGlyph, open && styles.infoGlyphOpen]}>?</Text>
    </Tap>
  );
}

function ScoreRowHead({ label, asked, missed, expandable, open, info, infoOpen, onInfo }) {
  return (
    <>
      <View style={styles.categoryHead}>
        <View style={styles.categoryLeft}>
          <Text style={styles.categoryLabel}>{label}</Text>
          {info ? <InfoButton label={label} open={infoOpen} onPress={onInfo} /> : null}
        </View>
        <View style={styles.categoryRight}>
          <Text style={[styles.categoryScore, missed > 0 && styles.categoryScoreMissed]}>
            {asked - missed} of {asked} right
          </Text>
          {expandable ? <Text style={styles.chevron}>{open ? '▴' : '▾'}</Text> : null}
        </View>
      </View>
      {info && infoOpen ? <Text style={styles.infoText}>{info}</Text> : null}
      <ScoreBar right={asked - missed} total={asked} />
    </>
  );
}

/**
 * Labelled score bars: `rows` are `{ key, label, asked, missed, info? }`.
 * Hides rows never asked. With `details` (`{ [key]: answers }`), a row opens
 * to list its answers; `info` adds a "?" that explains the row.
 */
export function ScoreRows({ rows, details }) {
  const [openKey, setOpenKey] = useState(null);
  const [infoKey, setInfoKey] = useState(null);
  const shown = rows.filter((row) => row.asked > 0);
  if (shown.length === 0) return null;

  const animate = () => LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  const toggle = (key) => {
    animate();
    setOpenKey((current) => (current === key ? null : key));
  };
  const toggleInfo = (key) => {
    animate();
    setInfoKey((current) => (current === key ? null : key));
  };

  return (
    <View style={styles.categories}>
      {shown.map(({ key, label, asked, missed, info }) => {
        const answers = details?.[key] ?? [];
        const headProps = {
          label,
          asked,
          missed,
          info,
          infoOpen: infoKey === key,
          onInfo: () => toggleInfo(key),
        };
        if (answers.length === 0) {
          return (
            <View key={key} style={styles.category}>
              <ScoreRowHead {...headProps} />
            </View>
          );
        }
        const open = openKey === key;
        return (
          <View key={key} style={styles.category}>
            <Tap
              onPress={() => toggle(key)}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={`${label}, ${asked - missed} of ${asked} right. ${open ? 'Hide' : 'Show'} your answers`}
              scale={0.99}
              style={styles.category}
            >
              <ScoreRowHead {...headProps} expandable open={open} />
            </Tap>
            {open ? (
              <View style={styles.misses}>
                {answers.map((answer) => (
                  <AnswerDetail key={answer.key} answer={answer} />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** Meaning / Translation / Grammar rows, each with a score bar. */
export function CategoryBars({ byType, details }) {
  return (
    <ScoreRows
      rows={WEAKNESS_TYPES.map((type) => ({
        key: type,
        label: WEAKNESS_LABEL[type],
        info: WEAKNESS_DEFINITION[type],
        ...byType[type],
      }))}
      details={details}
    />
  );
}

export function Section({ title, children, style }) {
  return (
    <View style={[styles.section, style]}>
      {title ? <Text style={styles.sectionTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

/** The "what comes next" card at the bottom of a report. */
export function NextCard({ eyebrow, title, body, buttonLabel, onPress, secondaryLabel, onSecondary }) {
  return (
    <View style={styles.next}>
      {eyebrow ? <Text style={styles.nextEyebrow}>{eyebrow}</Text> : null}
      {title ? <Text style={styles.nextTitle}>{title}</Text> : null}
      {body ? <Text style={styles.nextBody}>{body}</Text> : null}
      <Tap
        onPress={onPress}
        accessibilityRole="button"
        style={({ pressed }) => [styles.nextButton, pressed && styles.pressed]}
      >
        <Text style={styles.nextButtonText}>{buttonLabel}</Text>
      </Tap>
      {onSecondary ? (
        <Pressable onPress={onSecondary} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.nextSecondary}>{secondaryLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 20,
    gap: 4,
  },
  check: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.strongSoft,
    borderWidth: 2,
    borderColor: COLORS.strongBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  checkGlyph: {
    color: COLORS.strong,
    fontSize: 28,
    fontWeight: '800',
  },
  eyebrow: {
    ...TEXT.kicker,
    color: COLORS.accent,
    fontSize: 13,
    letterSpacing: 1.4,
  },
  headline: {
    ...TEXT.title,
    color: COLORS.primary,
    fontSize: 28,
    textAlign: 'center',
  },
  simpleTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  technical: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  technicalArabic: {
    fontFamily: FONTS.arabic,
    fontSize: 15,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 6,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 2,
  },
  tileHighlight: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  tileValue: {
    ...TEXT.title,
    color: COLORS.primary,
    fontSize: 24,
    fontVariant: ['tabular-nums'],
  },
  tileLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  tileSub: {
    color: COLORS.textMuted,
    fontSize: 11,
    textAlign: 'center',
  },
  tileTextHighlight: {
    color: COLORS.onPrimary,
  },
  bar: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceAlt,
  },
  barEmpty: {
    backgroundColor: COLORS.border,
  },
  barRight: {
    backgroundColor: COLORS.strong,
  },
  barMissed: {
    backgroundColor: COLORS.weak,
  },
  categories: {
    gap: 12,
  },
  category: {
    gap: 6,
  },
  categoryHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  categoryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  info: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  infoOpen: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  infoGlyph: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '800',
  },
  infoGlyphOpen: {
    color: COLORS.onPrimary,
  },
  infoText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  categoryLabel: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  categoryScore: {
    color: COLORS.strong,
    fontSize: 13,
    fontWeight: '700',
  },
  categoryScoreMissed: {
    color: COLORS.textSecondary,
  },
  categoryRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  chevron: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  misses: {
    gap: 10,
    marginTop: 4,
    padding: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceAlt,
  },
  miss: {
    gap: 3,
  },
  missHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  missArabic: {
    fontFamily: FONTS.arabic,
    color: COLORS.textPrimary,
    fontSize: 20,
    writingDirection: 'rtl',
  },
  missTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  missTag: {
    ...TEXT.kicker,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    overflow: 'hidden',
    backgroundColor: COLORS.weakSoft,
    color: COLORS.weak,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  missLesson: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  missContext: {
    fontFamily: FONTS.arabic,
    color: COLORS.textSecondary,
    fontSize: 15,
    writingDirection: 'rtl',
  },
  missPrompt: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  missAnswers: {
    fontSize: 14,
    lineHeight: 20,
  },
  missChosen: {
    color: COLORS.weak,
    fontWeight: '600',
    textDecorationLine: 'line-through',
  },
  missArrow: {
    color: COLORS.textMuted,
  },
  missCorrect: {
    color: COLORS.strong,
    fontWeight: '700',
  },
  section: {
    marginTop: 16,
    padding: 16,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  sectionTitle: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 1,
  },
  next: {
    marginTop: 24,
    padding: 20,
    borderRadius: RADII.xl,
    backgroundColor: COLORS.panelDeep,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    gap: 6,
  },
  nextEyebrow: {
    ...TEXT.kicker,
    color: COLORS.primary,
    fontSize: 13,
    letterSpacing: 1.4,
  },
  nextTitle: {
    ...TEXT.title,
    color: COLORS.onPanel,
    fontSize: 20,
  },
  nextBody: {
    color: COLORS.nightMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  nextButton: {
    marginTop: 12,
    paddingVertical: 15,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
  },
  nextButtonText: {
    ...TEXT.kicker,
    color: COLORS.onPrimary,
    fontSize: 18,
    letterSpacing: 0.4,
  },
  nextSecondary: {
    marginTop: 10,
    color: COLORS.nightMuted,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  pressed: {
  },
});
