import { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePostHog } from 'posthog-react-native';

import NewWordsReveal from '../components/NewWordsReveal';
import { useProgress } from '../components/ProgressContext';
import {
  CategoryBars,
  NextCard,
  ReportBanner,
  Section,
  StatRow,
  StatTile,
} from '../components/ReportParts';
import { useVocab } from '../components/VocabContext';
import { COLORS, RADII, TEXT } from '../theme';
import { chapterNewWords, chapterReport } from '../utils/lessonReport';
import { WEAKNESS_INFO, WEAKNESS_LABEL } from '../utils/progress';

/**
 * Shown when the learner finishes a chapter's last lesson: the words and
 * roots collected in the chapter, how each category went, the category to
 * focus on, and a handoff into the next chapter. `nextChapter` is `{ number, simpleTitle,
 * description, lessonKeys, firstKey }` or null at the end of the course.
 */
export default function ChapterReportScreen({
  chapterKey,
  hiddenRuleKeys,
  nextChapter,
  header,
  onStartNextChapter,
  onBackToChapter,
  onHome,
}) {
  const posthog = usePostHog();
  const { progress } = useProgress();
  const { entries, reduceMotion } = useVocab();
  const report = useMemo(
    () => chapterReport(progress, chapterKey, hiddenRuleKeys),
    [progress, chapterKey, hiddenRuleKeys]
  );
  const groups = useMemo(
    () => (report ? chapterNewWords(entries, report.lessons.map((l) => l.key)) : []),
    [entries, report]
  );
  const wordCount = groups.reduce((sum, group) => sum + group.words.length, 0);
  const rootCount = groups.filter((group) => group.root).length;

  useEffect(() => {
    if (!report) return;
    posthog?.capture('chapter_report_viewed', {
      chapter_key: chapterKey,
      lessons: report.lessons.length,
      words: report.totals.words,
      new_words: wordCount,
      roots: rootCount,
      asked: report.totals.asked,
      accuracy: report.totals.accuracy,
    });
    // Once per chapter report.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterKey]);

  if (!report) return null;
  const { totals } = report;
  const hasQuiz = totals.asked > 0;
  const weakest = totals.weakest;
  const words = wordCount > 0 ? wordCount : totals.words;
  const roots = wordCount > 0 ? rootCount : totals.roots.size;

  return (
    <View style={styles.body}>
      {header}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ReportBanner
          eyebrow={`${report.lessons.length} lessons`}
          headline={`Chapter ${report.number} complete`}
          simpleTitle={report.simpleTitle}
          title={report.title !== report.simpleTitle ? report.title : null}
          titleArabic={report.titleArabic}
        />

        <StatRow>
          <StatTile value={words} label={words === 1 ? 'Word' : 'Words'} />
          {roots > 0 ? <StatTile value={roots} label={roots === 1 ? 'Root' : 'Roots'} /> : null}
        </StatRow>

        <NewWordsReveal title="Words by root" groups={groups} reduceMotion={reduceMotion} />

        {hasQuiz ? (
          <Section title="By category">
            <CategoryBars byType={totals.byType} details={totals.answersByType} />
            <Text style={styles.note}>Tap a row to see your answers.</Text>
          </Section>
        ) : null}

        {weakest ? (
          <View style={styles.focus}>
            <Text style={styles.focusEyebrow}>Focus next</Text>
            <Text style={styles.focusTitle}>
              {WEAKNESS_LABEL[weakest.type]} · {weakest.missed} of {weakest.asked} missed
            </Text>
            <Text style={styles.focusBody}>{WEAKNESS_INFO[weakest.type]}</Text>
          </View>
        ) : null}

        {nextChapter ? (
          <NextCard
            eyebrow={`Chapter ${nextChapter.number} begins`}
            title={nextChapter.simpleTitle ?? nextChapter.title}
            body={[
              nextChapter.description,
              `${nextChapter.lessonKeys?.length ?? 0} lessons`,
            ]
              .filter(Boolean)
              .join('\n\n')}
            buttonLabel={`Start Chapter ${nextChapter.number} →`}
            onPress={onStartNextChapter}
            secondaryLabel={`Back to Chapter ${report.number}`}
            onSecondary={onBackToChapter}
          />
        ) : (
          <NextCard
            eyebrow="All caught up"
            title="You've completed the course so far"
            body="New chapters are on the way."
            buttonLabel="Back to home"
            onPress={onHome}
          />
        )}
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
  focus: {
    marginTop: 16,
    padding: 16,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.accentSoft,
    gap: 4,
  },
  focusEyebrow: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 1,
  },
  focusTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
  focusBody: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
});
