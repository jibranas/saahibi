import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  CHAPTERS,
  getChapterByKey,
  getLessonsForChapter,
} from '../data/chapters';
import { COLORS, RADII } from '../theme';
import CurriculumTitle from '../components/CurriculumTitle';
import LockIcon, { DoneIcon } from '../components/LockIcon';

function LessonRow({ lesson, lessonNumber, onPress, locked, complete }) {
  return (
    <Pressable
      onPress={locked ? undefined : onPress}
      disabled={locked}
      accessibilityState={{ disabled: locked }}
      accessibilityHint={locked ? 'Complete the previous lesson to unlock' : undefined}
      style={({ pressed }) => [
        styles.row,
        locked && styles.rowLocked,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={styles.rowBody}>
        <Text style={styles.lessonNo}>
          Lesson {lessonNumber}
          {complete ? '  ·  Complete' : locked ? '  ·  Locked' : ''}
        </Text>
        <CurriculumTitle
          size="compact"
          simpleTitle={lesson.simpleTitle}
          titleArabic={lesson.titleArabic}
          title={lesson.title}
        />
      </View>
      {locked ? (
        <LockIcon />
      ) : complete ? (
        <DoneIcon />
      ) : (
        <Text style={styles.arrow}>→</Text>
      )}
    </Pressable>
  );
}

export default function ChapterScreen({
  chapterKey,
  onOpenLesson,
  header,
  hiddenRuleKeys,
  locks,
}) {
  const chapter = getChapterByKey(chapterKey);
  const lessons = getLessonsForChapter(chapterKey, hiddenRuleKeys);
  const chapterIndex = CHAPTERS.findIndex((c) => c.key === chapterKey);
  const allOpen = lessons.every((row) => locks?.lessons?.[row.key]?.unlocked ?? true);

  if (!chapter) {
    return (
      <View style={styles.body}>
        {header}
        <View style={styles.centered}>
          <Text style={styles.empty}>Chapter not found.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.body}>
      {header}
      <FlatList
        data={lessons}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.chapterHeader}>
            <Text style={styles.kicker}>Chapter {chapterIndex + 1}</Text>
            <CurriculumTitle
              simpleTitle={chapter.simpleTitle}
              titleArabic={chapter.titleArabic}
              title={chapter.title}
            />
            {allOpen ? null : (
              <Text style={styles.lockHint}>
                Pass each lesson's quizzes to unlock the next one.
              </Text>
            )}
          </View>
        }
        renderItem={({ item, index }) => (
          <LessonRow
            lesson={item}
            lessonNumber={`${chapterIndex + 1}.${index + 1}`}
            locked={!(locks?.lessons?.[item.key]?.unlocked ?? true)}
            complete={Boolean(locks?.lessons?.[item.key]?.complete)}
            onPress={() => onOpenLesson(item.key)}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingTop: 52,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  empty: {
    fontSize: 16,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 40,
    gap: 12,
  },
  chapterHeader: {
    paddingTop: 16,
    paddingBottom: 12,
  },
  lockHint: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 10,
  },
  kicker: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  rowLocked: {
    opacity: 0.55,
    backgroundColor: COLORS.surfaceAlt,
  },
  rowPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
  rowBody: {
    flex: 1,
  },
  lessonNo: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  arrow: {
    color: COLORS.primary,
    fontSize: 18,
    fontWeight: '700',
  },
});
