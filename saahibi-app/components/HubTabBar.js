import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS, RADII } from '../theme';
import { OpenBookIcon, PlusOne, useVocabLanding, VocabCountBadge } from './VocabButton';
import { useVocab } from './VocabContext';

export const HUB_TAB_BAR_HEIGHT = Platform.OS === 'ios' ? 92 : 72;

function ChaptersIcon({ active }) {
  const stroke = active ? COLORS.primary : COLORS.textMuted;
  return (
    <View style={styles.iconBox}>
      <View style={[styles.book, { borderColor: stroke }]}>
        <View style={[styles.bookSpine, { backgroundColor: stroke }]} />
        <View style={[styles.bookLine, { backgroundColor: stroke }]} />
        <View style={[styles.bookLine, styles.bookLineShort, { backgroundColor: stroke }]} />
      </View>
    </View>
  );
}

function SheetsIcon({ active }) {
  const stroke = active ? COLORS.primary : COLORS.textMuted;
  return (
    <View style={styles.iconBox}>
      <View style={[styles.page, { borderColor: stroke }]}>
        <View style={[styles.pageLine, { backgroundColor: stroke }]} />
        <View style={[styles.pageLine, { backgroundColor: stroke }]} />
        <View style={[styles.pageLine, styles.pageLineShort, { backgroundColor: stroke }]} />
      </View>
    </View>
  );
}

function PracticeIcon({ active }) {
  const stroke = active ? COLORS.primary : COLORS.textMuted;
  return (
    <View style={styles.iconBox}>
      <View style={[styles.target, { borderColor: stroke }]}>
        <View style={[styles.targetDot, { backgroundColor: stroke }]} />
      </View>
    </View>
  );
}

function Tab({ label, active, onPress, icon }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.tab,
        active && styles.tabActive,
        pressed && styles.tabPressed,
      ]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      {icon}
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
    </Pressable>
  );
}

/**
 * The Vocab tab. While the hub bar is up it is where words collected off
 * example cards (e.g. a new word in Practice) fly to, with the same count
 * badge, bounce and "+1" as the lesson's Vocab button.
 */
function VocabTab({ active, onPress }) {
  const { landedCount } = useVocab();
  const { anchorRef, bounce, glow, plusStyle } = useVocabLanding();
  return (
    <Animated.View style={[styles.tabSlot, { transform: [{ scale: bounce }] }]}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.tab,
          active && styles.tabActive,
          pressed && styles.tabPressed,
        ]}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`Vocab, ${landedCount} words`}
      >
        <Animated.View pointerEvents="none" style={[styles.glow, { opacity: glow }]} />
        <View ref={anchorRef} collapsable={false} style={styles.iconBox}>
          <OpenBookIcon color={active ? COLORS.primary : COLORS.textMuted} />
        </View>
        <Text style={[styles.label, active && styles.labelActive]}>Vocab</Text>
      </Pressable>
      <VocabCountBadge count={landedCount} style={styles.vocabBadge} />
      <PlusOne style={plusStyle} />
    </Animated.View>
  );
}

/**
 * Hub bar: Chapters, plus Sheets once the learner has opened a cheat card,
 * Vocab once they have collected a word, and Practice once they have
 * completed a lesson.
 */
export default function HubTabBar({
  active,
  onChapters,
  onCheatSheets,
  onVocab,
  onPractice,
  showSheets = false,
  showVocab = false,
  showPractice = false,
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        <Tab
          label="Chapters"
          active={active === 'home'}
          onPress={onChapters}
          icon={<ChaptersIcon active={active === 'home'} />}
        />
        {showSheets ? (
          <Tab
            label="Sheets"
            active={active === 'cheatsheets'}
            onPress={onCheatSheets}
            icon={<SheetsIcon active={active === 'cheatsheets'} />}
          />
        ) : null}
        {showVocab ? <VocabTab active={active === 'vocab'} onPress={onVocab} /> : null}
        {showPractice ? (
          <Tab
            label="Practice"
            active={active === 'practice'}
            onPress={onPractice}
            icon={<PracticeIcon active={active === 'practice'} />}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexShrink: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 22 : 10,
    backgroundColor: COLORS.background,
  },
  bar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 6,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 6,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: RADII.lg,
    gap: 4,
  },
  tabActive: {
    backgroundColor: COLORS.primarySoft,
  },
  tabSlot: {
    flex: 1,
  },
  glow: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.accentSoft,
  },
  vocabBadge: {
    top: -4,
    right: 6,
  },
  tabPressed: {
    opacity: 0.75,
  },
  label: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  labelActive: {
    color: COLORS.primary,
  },
  iconBox: {
    height: 24,
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  book: {
    width: 18,
    height: 20,
    borderWidth: 1.6,
    borderRadius: 3,
    paddingTop: 5,
    paddingHorizontal: 3,
    gap: 2.5,
  },
  bookSpine: {
    position: 'absolute',
    left: 3,
    top: 2,
    bottom: 2,
    width: 1.6,
    borderRadius: 1,
  },
  bookLine: {
    height: 1.5,
    marginLeft: 4,
    borderRadius: 1,
    opacity: 0.85,
  },
  bookLineShort: {
    width: '62%',
  },
  page: {
    width: 15,
    height: 20,
    borderWidth: 1.6,
    borderRadius: 1.5,
    paddingTop: 5,
    paddingHorizontal: 2.5,
    gap: 2.5,
  },
  pageLine: {
    height: 1.4,
    borderRadius: 1,
    opacity: 0.85,
  },
  pageLineShort: {
    width: '55%',
  },
  target: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
});
