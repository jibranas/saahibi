import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS, RADII, TEXT, TYPE } from '../theme';
import Tap from './Tap';
import { missExplanation } from '../utils/quizQuestions';

/**
 * One multiple-choice question, rendered as a page in the lesson stream or
 * in Practice. `question` is `{ arabic, context?, prompt, options,
 * correctIndex, type, rule? }`; `answered` is `{ chosen, correct }` once a
 * choice is made — the right option turns green, a wrong pick turns soft red,
 * and a line explains what to look at.
 */
export default function QuizCard({
  question,
  item,
  answered,
  onAnswer,
  kicker = 'Quick check',
  badge,
  missNote,
  footer,
}) {
  const done = answered != null;

  return (
    <View style={styles.card}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.stage}>
          <View style={styles.top}>
            <Text style={styles.kicker}>{kicker}</Text>
            {badge ? <Text style={styles.badge}>{badge}</Text> : null}
          </View>

          <Text style={styles.arabic}>{question.arabic}</Text>
          {question.context ? <Text style={styles.context}>{question.context}</Text> : null}
          <Text style={styles.prompt}>{question.prompt}</Text>
        </View>

        <View style={styles.options}>
          {question.options.map((option, i) => {
            const isCorrect = i === question.correctIndex;
            const isChosen = done && answered.chosen === i;
            const state = !done ? 'idle' : isCorrect ? 'right' : isChosen ? 'wrong' : 'faded';
            return (
              <Tap
                key={`${option}-${i}`}
                disabled={done}
                onPress={() => onAnswer?.(i)}
                style={({ pressed }) => [
                  styles.option,
                  pressed && styles.optionPressed,
                  state === 'right' && styles.optionRight,
                  state === 'wrong' && styles.optionWrong,
                  state === 'faded' && styles.optionFaded,
                ]}
                accessibilityRole="button"
                accessibilityState={{ disabled: done, selected: isChosen }}
              >
                <Text
                  style={[
                    styles.optionText,
                    state === 'right' && styles.optionTextRight,
                    state === 'wrong' && styles.optionTextWrong,
                  ]}
                >
                  {option}
                </Text>
              </Tap>
            );
          })}
        </View>

        {done ? (
          <View style={styles.after}>
            {answered.correct ? (
              <Text style={[styles.verdict, styles.verdictRight]}>Correct</Text>
            ) : (
              <>
                <Text style={[styles.verdict, styles.verdictWrong]}>Not quite</Text>
                <Text style={styles.explain}>{missExplanation(item, question)}</Text>
                {missNote ? <Text style={styles.followUp}>{missNote}</Text> : null}
              </>
            )}
          </View>
        ) : null}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  stage: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 22,
    alignItems: 'center',
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  kicker: {
    ...TEXT.kicker,
    color: COLORS.accent,
    fontSize: TYPE.kicker + 2,
    letterSpacing: 1.6,
  },
  badge: {
    ...TEXT.kicker,
    color: COLORS.primary,
    backgroundColor: COLORS.surface,
    fontSize: 12,
    letterSpacing: 0.8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  arabic: {
    fontFamily: FONTS.arabic,
    fontSize: TYPE.arabicHuge,
    color: COLORS.primary,
    textAlign: 'center',
    writingDirection: 'rtl',
    lineHeight: TYPE.arabicHuge * 1.7,
  },
  context: {
    fontFamily: FONTS.arabic,
    fontSize: 22,
    color: COLORS.textSecondary,
    textAlign: 'center',
    writingDirection: 'rtl',
    lineHeight: 40,
  },
  prompt: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 4,
  },
  options: {
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 8,
  },
  option: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surfaceAlt,
    paddingVertical: 15,
    paddingHorizontal: 16,
  },
  optionPressed: {
  },
  optionRight: {
    backgroundColor: COLORS.strongSoft,
    borderColor: COLORS.strongBorder,
  },
  optionWrong: {
    backgroundColor: COLORS.weakSoft,
    borderColor: COLORS.weakBorder,
  },
  optionFaded: {
    opacity: 0.45,
  },
  optionText: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  optionTextRight: {
    color: COLORS.strong,
  },
  optionTextWrong: {
    color: COLORS.weak,
  },
  after: {
    marginTop: 8,
    marginBottom: 12,
    paddingHorizontal: 24,
    gap: 6,
    alignItems: 'center',
  },
  verdict: {
    fontSize: 15,
    fontWeight: '800',
  },
  verdictRight: {
    color: COLORS.strong,
  },
  verdictWrong: {
    color: COLORS.weak,
  },
  explain: {
    color: COLORS.textPrimary,
    fontSize: 14,
    textAlign: 'center',
  },
  followUp: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
});
