import { FlatList, Platform, StyleSheet, Text, View } from 'react-native';

import { CHAPTERS, getLessonsForChapter } from '../data/chapters';
import { COLORS, RADII, TEXT } from '../theme';
import CurriculumTitle from '../components/CurriculumTitle';
import LockIcon, { DoneIcon } from '../components/LockIcon';
import Tap from '../components/Tap';

function ChapterCard({ chapter, index, lessonCount, onPress, lock }) {
  const locked = lock ? !lock.unlocked : false;
  return (
    <Tap
      onPress={locked ? undefined : onPress}
      disabled={locked}
      accessibilityState={{ disabled: locked }}
      accessibilityHint={locked ? 'Complete the previous chapter to unlock' : undefined}
      style={[styles.card, locked && styles.cardLocked]}
    >
      <View style={styles.cardTop}>
        <Text style={styles.chapterNo}>Chapter {index + 1}</Text>
        {locked ? <LockIcon /> : lock?.complete ? <DoneIcon /> : null}
      </View>

      <CurriculumTitle
        size="card"
        simpleTitle={chapter.simpleTitle}
        titleArabic={chapter.titleArabic}
        title={chapter.title}
      />

      <View style={styles.cardFooter}>
        <Text style={styles.lessonCount}>
          {locked
            ? 'Finish the previous chapter'
            : lock && lock.done > 0
              ? `${lock.done} / ${lock.total} complete`
              : `${lessonCount} ${lessonCount === 1 ? 'lesson' : 'lessons'}`}
        </Text>
        {locked ? null : <Text style={styles.arrow}>→</Text>}
      </View>
    </Tap>
  );
}

function ResumeCard({ resume }) {
  const continuing = resume.mode === 'continue';
  const share =
    continuing && resume.total > 0
      ? Math.min(1, Math.max(0, resume.revealed / resume.total))
      : 0;
  return (
    <Tap
      onPress={resume.onPress}
      accessibilityRole="button"
      accessibilityLabel={
        continuing
          ? `Continue ${resume.title}, card ${resume.index + 1} of ${resume.total}`
          : `Up next: ${resume.title}`
      }
      style={styles.resume}
    >
      <View style={styles.resumeTop}>
        <Text style={styles.resumeKicker}>
          {continuing ? 'Continue' : 'Up next'}
          {resume.chapterNo > 0 ? `  ·  Chapter ${resume.chapterNo}` : ''}
        </Text>
        <View style={styles.resumeGo}>
          <Text style={styles.resumeGoText}>→</Text>
        </View>
      </View>
      <Text style={styles.resumeTitle} numberOfLines={2}>
        {resume.title}
      </Text>
      {continuing ? (
        <>
          <Text style={styles.resumeMeta}>
            Card {resume.index + 1} of {resume.total}
          </Text>
          <View style={styles.resumeTrack}>
            <View style={[styles.resumeFill, { width: `${share * 100}%` }]} />
          </View>
        </>
      ) : (
        <Text style={styles.resumeMeta}>Start the next lesson</Text>
      )}
    </Tap>
  );
}

export default function HomeScreen({
  onNavigate,
  hiddenRuleKeys,
  hiddenChapterKeys,
  resume,
  locks,
}) {
  const hiddenChapters = hiddenChapterKeys ?? new Set();
  const chapters = CHAPTERS.filter((chapter) => !hiddenChapters.has(chapter.key));

  return (
    <View style={styles.root}>
      <FlatList
        data={chapters}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.brand}>Saahibi</Text>
            <Text style={styles.tag}>Your companion to Qur'anic Arabic</Text>
            {resume ? (
              <View style={styles.resumeWrap}>
                <ResumeCard resume={resume} />
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <ChapterCard
            chapter={item}
            index={index}
            lessonCount={getLessonsForChapter(item.key, hiddenRuleKeys).length}
            lock={locks?.chapters?.[item.key]}
            onPress={() => onNavigate(`chapter:${item.key}`)}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingTop: Platform.OS === 'ios' ? 60 : 36,
  },
  header: {
    paddingHorizontal: 4,
    paddingBottom: 20,
    // Leave room for the global top-right Feedback control.
    paddingRight: 108,
  },
  brand: {
    ...TEXT.display,
    color: COLORS.textPrimary,
    fontSize: 48,
    lineHeight: 50,
  },
  tag: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 4,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  cardLocked: {
    opacity: 0.5,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chapterNo: {
    ...TEXT.kicker,
    color: COLORS.primary,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  lessonCount: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
  },
  arrow: {
    color: COLORS.primary,
    fontSize: 18,
    fontWeight: '700',
  },
  resumeWrap: {
    // The header reserves room for the Feedback control; the card can use it.
    marginRight: -104,
    marginTop: 20,
  },
  resume: {
    backgroundColor: COLORS.panelDeep,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    padding: 18,
    gap: 6,
  },
  resumeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resumeKicker: {
    ...TEXT.kicker,
    color: COLORS.primary,
  },
  resumeGo: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeGoText: {
    color: COLORS.onPrimary,
    fontSize: 17,
    fontWeight: '800',
  },
  resumeTitle: {
    ...TEXT.title,
    color: COLORS.onPanel,
  },
  resumeMeta: {
    color: COLORS.onPanel,
    opacity: 0.7,
    fontSize: 13,
  },
  resumeTrack: {
    height: 4,
    borderRadius: 2,
    marginTop: 8,
    backgroundColor: COLORS.glassStrong,
    overflow: 'hidden',
  },
  resumeFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: COLORS.accent,
  },
});
