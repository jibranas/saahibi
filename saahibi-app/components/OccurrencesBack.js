import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { COLORS, FONTS, RADII, TEXT } from '../theme';
import Tap from './Tap';
import { forArabicDisplay } from '../utils/arabicDisplay';
import { playAyahAudio, stopAyahAudio } from '../utils/ayahAudio';
import { formatAyahReference } from '../utils/surahNames';
import ArabicWord from './ArabicWord';
import GrammarChips from './GrammarChips';

function occurrenceKey(occurrence) {
  return `${occurrence.surahId}:${occurrence.ayahNo}:${occurrence.startWordNo}`;
}

function PlayButton({ playing, onPress }) {
  return (
    <Tap
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Stop recitation' : 'Play this ayah'}
      style={({ pressed }) => [
        styles.playButton,
        playing && styles.playButtonActive,
        pressed && styles.playButtonPressed,
      ]}
    >
      <Text style={styles.playGlyph}>{playing ? '■' : '▶'}</Text>
    </Tap>
  );
}

/** Word-by-word English, with the example's words highlighted. */
function AyahTranslation({ words }) {
  const parts = (words ?? []).filter((word) => word.translation);
  if (parts.length === 0) return null;

  return (
    <Text style={styles.translation}>
      {parts.map((word, i) => (
        <Text key={`${word.wordNo}-${i}`}>
          {i > 0 ? ' ' : ''}
          <Text
            style={
              word.matched ? styles.translationMatched : styles.translationWord
            }
          >
            {word.translation}
          </Text>
        </Text>
      ))}
    </Text>
  );
}

/** The full verse, with the example's words highlighted. */
function AyahText({ words }) {
  return (
    <View style={styles.ayah}>
      {words.map((word) =>
        word.matched ? (
          <View key={`${word.wordNo}`} style={styles.ayahWordHit}>
            <Text style={[styles.ayahWord, styles.ayahWordHitText]}>
              {forArabicDisplay(word.text)}
            </Text>
          </View>
        ) : (
          <Text key={`${word.wordNo}`} style={styles.ayahWord}>
            {forArabicDisplay(word.text)}
          </Text>
        )
      )}
    </View>
  );
}

/**
 * Compact reminder of which example this Quran list belongs to — a small
 * reference above the scrolling verses, so the ayat stay the focus.
 */
function ExampleIdentity({ words, translation, chapterKey }) {
  const list = words ?? [];
  if (list.length === 0 && !translation) return null;

  const isSingleWord = list.length === 1;
  const arabicSize = isSingleWord ? 22 : 18;

  return (
    <View style={styles.identity}>
      <View style={styles.identityHead}>
        {list.length > 0 ? (
          <View style={styles.identityWordPlate}>
            <Text style={styles.identityPhrase} numberOfLines={1}>
              {list.map((word, i) => (
                <Text key={`${word.wordNo ?? word.text}-${i}`}>
                  {i > 0 ? ' ' : ''}
                  <ArabicWord
                    text={word.text}
                    root={word.grammar?.root}
                    partOfSpeech={word.grammar?.partOfSpeech}
                    fontSize={arabicSize}
                    color={COLORS.textPrimary}
                    style={styles.identityArabic}
                  />
                </Text>
              ))}
            </Text>
          </View>
        ) : null}

        {translation ? (
          <Text style={styles.identityTranslation} numberOfLines={1}>
            “{translation}”
          </Text>
        ) : null}
      </View>

      {isSingleWord ? (
        <GrammarChips
          grammar={list[0].grammar}
          chapterKey={chapterKey}
          showHeading={false}
          onDark
          compact
        />
      ) : list.length > 1 ? (
        <View style={styles.identityWords}>
          {list.map((word, i) => (
            <View
              key={`${word.wordNo ?? word.text}-${i}`}
              style={styles.identityWordRow}
            >
              <ArabicWord
                text={word.text}
                root={word.grammar?.root}
                partOfSpeech={word.grammar?.partOfSpeech}
                fontSize={16}
                color={COLORS.onPanel}
                style={styles.identityArabicSmall}
              />
              <GrammarChips
                grammar={word.grammar}
                chapterKey={chapterKey}
                showHeading={false}
                onDark
                compact
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function OccurrenceRow({ occurrence, playing, onTogglePlay }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowHeader}>
        <PlayButton playing={playing} onPress={onTogglePlay} />
        <Text style={styles.reference}>
          {formatAyahReference(occurrence.surahId, occurrence.ayahNo)}
        </Text>
      </View>

      <AyahText words={occurrence.words ?? []} />
      <AyahTranslation words={occurrence.words ?? []} />
    </View>
  );
}

/**
 * The card's second back face: the example identity (phrase, translation,
 * grammar) pinned at the top, then every ayah containing the phrase with
 * recitation. Occurrences are paged (`onLoadMore` fetches the next page),
 * because a common word can appear hundreds of times.
 */
export default function OccurrencesBack({
  words,
  translation,
  chapterKey,
  occurrences,
  total,
  loading,
  loadingMore,
  error,
  hasMore,
  onLoadMore,
  onFlipBack,
}) {
  const [playingKey, setPlayingKey] = useState(null);

  const onTogglePlay = useCallback(
    (occurrence) => {
      const key = occurrenceKey(occurrence);
      if (playingKey === key) {
        stopAyahAudio();
        setPlayingKey(null);
        return;
      }
      setPlayingKey(key);
      playAyahAudio(occurrence).then(() => {
        // Only clear if this verse is still the one playing — a newer tap will
        // have already moved the highlight on.
        setPlayingKey((current) => (current === key ? null : current));
      });
    },
    [playingKey]
  );

  const countLabel =
    total === 1 ? 'Found once in the Quran' : `Found ${total} times in the Quran`;

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>In the Quran</Text>
        </View>
        <Tap
          onPress={onFlipBack}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Flip back"
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.backButtonPressed,
          ]}
        >
          <Text style={styles.backButtonText}>Done ↺</Text>
        </Tap>
      </View>

      <ExampleIdentity
        words={words}
        translation={translation}
        chapterKey={chapterKey}
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="small" color={COLORS.onPanel} />
          <Text style={styles.centeredText}>Searching the Quran…</Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.centeredText}>{error}</Text>
        </View>
      ) : (
        <>
          <Text style={styles.count}>{countLabel}</Text>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            {occurrences.map((occurrence) => {
              const key = occurrenceKey(occurrence);
              return (
                <OccurrenceRow
                  key={key}
                  occurrence={occurrence}
                  playing={playingKey === key}
                  onTogglePlay={() => onTogglePlay(occurrence)}
                />
              );
            })}

            {hasMore ? (
              <Tap
                onPress={onLoadMore}
                disabled={loadingMore}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.loadMore,
                  pressed && styles.loadMorePressed,
                ]}
              >
                {loadingMore ? (
                  <ActivityIndicator size="small" color={COLORS.onPanel} />
                ) : (
                  <Text style={styles.loadMoreText}>
                    Load more · {occurrences.length} of {total}
                  </Text>
                )}
              </Tap>
            ) : null}
          </ScrollView>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  badge: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.onPanel,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  badgeText: {
    ...TEXT.kicker,
    color: COLORS.onPanel,
    fontSize: 12,
    letterSpacing: 1.2,
  },
  backButton: {
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    backgroundColor: COLORS.glassStrong,
  },
  backButtonPressed: {
  },
  backButtonText: {
    color: COLORS.onPanel,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  identity: {
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.glassBorder,
  },
  identityHead: {
    alignItems: 'center',
    marginBottom: 4,
  },
  identityWordPlate: {
    backgroundColor: COLORS.glass,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    paddingVertical: 2,
    marginBottom: 4,
  },
  identityPhrase: {
    fontFamily: FONTS.arabic,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  identityArabic: {
    lineHeight: 30,
  },
  identityArabicSmall: {
    lineHeight: 24,
  },
  identityTranslation: {
    color: COLORS.onPanel,
    opacity: 0.75,
    fontSize: 12,
    fontStyle: 'italic',
    lineHeight: 16,
    textAlign: 'center',
  },
  identityWords: {
    gap: 4,
  },
  identityWordRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  count: {
    color: COLORS.onPanel,
    opacity: 0.75,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 8,
    gap: 12,
  },
  row: {
    backgroundColor: COLORS.glass,
    borderRadius: RADII.md,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 8,
  },
  reference: {
    ...TEXT.kicker,
    flexShrink: 1,
    color: COLORS.onPanel,
    opacity: 0.8,
    fontSize: 13,
    letterSpacing: 0.8,
    textAlign: 'right',
  },
  playButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: COLORS.onPanel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButtonActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  playButtonPressed: {
  },
  playGlyph: {
    color: COLORS.onPanel,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 13,
  },
  ayah: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 2,
  },
  ayahWord: {
    fontFamily: FONTS.arabic,
    fontSize: 22,
    lineHeight: 40,
    color: COLORS.onPanel,
  },
  ayahWordHit: {
    backgroundColor: COLORS.accent,
    borderRadius: 4,
    paddingHorizontal: 3,
  },
  ayahWordHitText: {
    color: COLORS.onAccent,
  },
  translation: {
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 19,
    marginTop: 10,
  },
  translationWord: {
    color: COLORS.onPanel,
    opacity: 0.8,
  },
  translationMatched: {
    backgroundColor: COLORS.accent,
    color: COLORS.onAccent,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 20,
  },
  centeredText: {
    color: COLORS.onPanel,
    fontSize: 14,
    textAlign: 'center',
  },
  loadMore: {
    alignSelf: 'center',
    marginTop: 4,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
    borderColor: COLORS.onPanel,
    minWidth: 180,
    alignItems: 'center',
  },
  loadMorePressed: {
  },
  loadMoreText: {
    color: COLORS.onPanel,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
});
