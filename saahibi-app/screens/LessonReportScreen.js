import { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePostHog } from 'posthog-react-native';

import { getLessonNumber } from '../data/chapters';
import { getRuleByKey } from '../data/rules';
import NewWordsReveal from '../components/NewWordsReveal';
import { useProgress } from '../components/ProgressContext';
import { CategoryBars, NextCard, ReportBanner, Section } from '../components/ReportParts';
import { useVocab } from '../components/VocabContext';
import { COLORS } from '../theme';
import { lessonNewWords, lessonReport } from '../utils/lessonReport';

/**
 * Shown between lessons: how the learner did in the lesson they just
 * finished, then a clear "Up next". At the end of a chapter the next step is
 * the chapter summary instead of the next lesson.
 *
 * `step` is `nextStep(ruleKey)`. `nextUnlocked` says whether `step.nextKey`
 * can be opened.
 */
export default function LessonReportScreen({
  ruleKey,
  step,
  nextUnlocked,
  header,
  onStartNext,
  onChapterSummary,
  onBackToChapter,
}) {
  const posthog = usePostHog();
  const { progress } = useProgress();
  const { entries, reduceMotion } = useVocab();
  const report = useMemo(() => lessonReport(progress, ruleKey), [progress, ruleKey]);
  const newWords = useMemo(() => lessonNewWords(entries, ruleKey), [entries, ruleKey]);
  const chapterNo = step.chapter?.number;
  const missed = Object.values(report.byType).some((t) => t.missed > 0);

  useEffect(() => {
    posthog?.capture('lesson_report_viewed', {
      rule_key: ruleKey,
      words: report.words,
      new_words: newWords.length,
      asked: report.asked,
      accuracy: report.accuracy,
    });
    // Once per lesson report.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruleKey]);

  let next;
  if (!step.sameChapter) {
    next = (
      <NextCard
        eyebrow={chapterNo ? `End of Chapter ${chapterNo}` : 'End of chapter'}
        title="You've finished every lesson in this chapter"
        body="See how the whole chapter went before you move on."
        buttonLabel="See chapter summary →"
        onPress={onChapterSummary}
        secondaryLabel="Back to chapter"
        onSecondary={onBackToChapter}
      />
    );
  } else if (step.nextKey && nextUnlocked) {
    const nextRule = getRuleByKey(step.nextKey);
    const nextNo = getLessonNumber(step.nextKey);
    next = (
      <NextCard
        eyebrow={nextNo ? `Up next · Lesson ${nextNo}` : 'Up next'}
        title={nextRule?.simpleTitle ?? nextRule?.title}
        body={nextRule?.title && nextRule.title !== nextRule.simpleTitle ? nextRule.title : null}
        buttonLabel={nextNo ? `Start Lesson ${nextNo} →` : 'Start next lesson →'}
        onPress={onStartNext}
        secondaryLabel="Back to chapter"
        onSecondary={onBackToChapter}
      />
    );
  } else {
    next = (
      <NextCard
        eyebrow="Up next"
        title="The next lesson is still locked"
        buttonLabel="Back to chapter"
        onPress={onBackToChapter}
      />
    );
  }

  return (
    <View style={styles.body}>
      {header}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ReportBanner
          eyebrow={[chapterNo ? `Chapter ${chapterNo}` : null, report.number ? `Lesson ${report.number}` : null]
            .filter(Boolean)
            .join(' · ')}
          headline="Lesson complete"
          simpleTitle={report.simpleTitle}
          title={report.title !== report.simpleTitle ? report.title : null}
          titleArabic={report.titleArabic}
        />

        <NewWordsReveal title="New words" words={newWords} reduceMotion={reduceMotion} />

        {report.hasQuiz ? (
          <Section title="How you did">
            <CategoryBars byType={report.byType} details={report.answersByType} />
            {missed ? (
              <Text style={styles.note}>
                Tap a row to see your answers. Missed words are waiting in Vocab → Weak.
              </Text>
            ) : (
              <Text style={styles.noteGood}>No mistakes in this lesson. Tap a row to see your answers.</Text>
            )}
          </Section>
        ) : null}

        {next}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingTop: 52,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  note: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  noteGood: {
    color: COLORS.strong,
    fontSize: 13,
    fontWeight: '700',
  },
});
