import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CHAPTERS, getLessonsForChapter } from '../data/chapters';
import { COLORS, RADII } from '../theme';
import CurriculumTitle from '../components/CurriculumTitle';
import LockIcon, { DoneIcon } from '../components/LockIcon';

function ChapterCard({ chapter, index, lessonCount, onPress, lock }) {
  const locked = lock ? !lock.unlocked : false;
  return (
    <Pressable
      onPress={locked ? undefined : onPress}
      disabled={locked}
      accessibilityState={{ disabled: locked }}
      accessibilityHint={locked ? 'Complete the previous chapter to unlock' : undefined}
      style={({ pressed }) => [
        styles.card,
        locked && styles.cardLocked,
        pressed && styles.cardPressed,
      ]}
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
    </Pressable>
  );
}

function ResumeCard({ resume }) {
  const continuing = resume.mode === 'continue';
  const share =
    continuing && resume.total > 0
      ? Math.min(1, Math.max(0, resume.revealed / resume.total))
      : 0;
  return (
    <Pressable
      onPress={resume.onPress}
      accessibilityRole="button"
      accessibilityLabel={
        continuing
          ? `Continue ${resume.title}, card ${resume.index + 1} of ${resume.total}`
          : `Up next: ${resume.title}`
      }
      style={({ pressed }) => [styles.resume, pressed && styles.cardPressed]}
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
    </Pressable>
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
    color: COLORS.primary,
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  tag: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 6,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 16,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  cardLocked: {
    opacity: 0.6,
    backgroundColor: COLORS.surfaceAlt,
    shadowOpacity: 0,
    elevation: 0,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
  chapterNo: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  lessonCount: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  arrow: {
    color: COLORS.accent,
    fontSize: 18,
    fontWeight: '700',
  },
  resumeWrap: {
    // The header reserves room for the Feedback control; the card can use it.
    marginRight: -104,
    marginTop: 20,
  },
  resume: {
    backgroundColor: COLORS.surfaceDeep,
    borderRadius: RADII.xl,
    padding: 20,
    gap: 6,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 5,
  },
  resumeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resumeKicker: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  resumeGo: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeGoText: {
    color: COLORS.surfaceDeep,
    fontSize: 16,
    fontWeight: '800',
  },
  resumeTitle: {
    color: COLORS.onPrimary,
    fontSize: 20,
    fontWeight: '700',
  },
  resumeMeta: {
    color: COLORS.onPrimary,
    opacity: 0.7,
    fontSize: 13,
  },
  resumeTrack: {
    height: 4,
    borderRadius: 2,
    marginTop: 8,
    backgroundColor: 'rgba(247, 245, 238, 0.18)',
    overflow: 'hidden',
  },
  resumeFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: COLORS.accent,
  },
});
