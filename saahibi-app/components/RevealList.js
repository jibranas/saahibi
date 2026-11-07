import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { COLORS, RADII } from '../theme';
import CheatSheetsButton from './CheatSheetsButton';
import VocabButton from './VocabButton';

// Small gap so the last card doesn't clip against the sticky footer border.
const PAGE_BOTTOM_GAP = 4;

/**
 * Renders a list of items one-at-a-time with a sticky "Next example" button
 * and an optional "Next lesson" button below it. Each revealed item fills
 * nearly the entire list viewport so the user never needs to scroll to find
 * the "Next example" button.
 *
 * Props:
 *  - data / keyExtractor / renderItem / style / contentContainerStyle
 *    renderItem receives `isActive` for the page filling the viewport
 *  - continueLabel — label for the "next" button (default: 'Next example →')
 *  - doneLabel      — shown when all examples are revealed
 *  - onAdvance      — called every time a new item is revealed
 *  - onNextLesson   — when provided renders a secondary "Next lesson" button
 *  - nextLessonLabel
 *  - onCheatSheets  — when provided renders a "Sheets" button beside the primary one
 *  - onVocab        — when provided renders a "Vocab" button that new words fly into
 *  - note           — small text rendered below the buttons (e.g. "5 shown · 42 matches")
 *  - initialIndex / initialRevealed — position to reopen at (read once, at mount)
 *  - onProgress     — `({ index, revealed, total })` whenever the position changes
 *  - continueDisabled / disabledLabel — hold the learner on the current page
 *                     (e.g. an unanswered quiz)
 *  - countLabel     — replaces the "revealed / total" count on the button
 *
 * `data` may grow while the list is open (the inline quiz inserts pages into
 * the unrevealed part); the reveal position is only reset when the first
 * item changes, i.e. a different list is shown.
 */
export default function RevealList({
  data,
  keyExtractor,
  renderItem,
  style,
  contentContainerStyle,
  continueLabel = 'Next example →',
  doneLabel = "You've reached the end of this lesson",
  onAdvance,
  onNextLesson,
  nextLessonLabel = 'Next lesson →',
  onCheatSheets,
  onVocab,
  note,
  initialIndex = 0,
  initialRevealed = 1,
  onProgress,
  continueDisabled = false,
  disabledLabel = 'Answer to continue',
  countLabel,
}) {
  // Only the position at mount is restored; later prop changes are just the
  // parent echoing our own progress back.
  const initialRef = useRef({ index: initialIndex, revealed: initialRevealed });
  const seed = useCallback((items) => {
    const n = items.length;
    if (n === 0) return { count: 0, index: 0 };
    const index = Math.min(Math.max(initialRef.current.index || 0, 0), n - 1);
    const count = Math.min(
      Math.max(initialRef.current.revealed || 1, index + 1, 1),
      n
    );
    return { count, index };
  }, []);

  const [visibleCount, setVisibleCount] = useState(() => seed(data).count);
  const [focusedIndex, setFocusedIndex] = useState(() => seed(data).index);
  const [listHeight, setListHeight] = useState(0);
  const listRef = useRef(null);
  const shouldScrollRef = useRef(false);
  // While restoring, ignore viewability reports for cards other than the
  // restored one so card 0 never briefly becomes active (and plays audio).
  const restoreTargetRef = useRef(seed(data).index > 0 ? seed(data).index : null);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const onViewableItemsChanged = useRef(({ viewableItems }) => {
    const visibleItem = viewableItems.find(
      (entry) => entry.isViewable && entry.index != null
    );
    if (!visibleItem) return;
    const target = restoreTargetRef.current;
    if (target != null) {
      if (visibleItem.index !== target) return;
      restoreTargetRef.current = null;
    }
    setFocusedIndex(visibleItem.index);
  }).current;

  const dataRef = useRef(data);
  dataRef.current = data;
  const firstKey = data.length > 0 ? keyExtractor(data[0], 0) : null;
  useEffect(() => {
    const { count, index } = seed(dataRef.current);
    setVisibleCount(count);
    setFocusedIndex(index);
    shouldScrollRef.current = false;
  }, [firstKey, seed]);

  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  useEffect(() => {
    if (data.length === 0) return;
    onProgressRef.current?.({
      index: focusedIndex,
      revealed: visibleCount,
      total: data.length,
    });
  }, [focusedIndex, visibleCount, data.length]);

  const visible = data.slice(0, visibleCount);
  const hasMore = visibleCount < data.length;
  const total = data.length;

  const onListLayout = useCallback((e) => {
    setListHeight(e.nativeEvent.layout.height);
  }, []);

  const onContinue = useCallback(() => {
    if (visibleCount >= total || continueDisabled) return;
    shouldScrollRef.current = true;
    setFocusedIndex(visibleCount);
    setVisibleCount((c) => Math.min(c + 1, total));
    onAdvance?.();
  }, [visibleCount, total, onAdvance, continueDisabled]);

  const onContentSizeChange = useCallback(() => {
    if (shouldScrollRef.current) {
      shouldScrollRef.current = false;
      requestAnimationFrame(() => {
        // Scroll so the newly revealed item is at the top of the viewport.
        listRef.current?.scrollToIndex({
          index: visibleCount - 1,
          animated: true,
          viewPosition: 0,
        });
      });
    }
  }, [visibleCount]);

  const onScrollToIndexFailed = useCallback(
    ({ averageItemLength, index }) => {
      const offset = averageItemLength * index;
      listRef.current?.scrollToOffset({ offset, animated: true });
    },
    []
  );

  // Wrap each rendered item in a page container that fills the viewport height.
  // The card inside stretches to fill the container via flex: 1.
  const renderPage = useCallback(
    (info) => (
      <View
        style={[
          styles.page,
          listHeight > 0 && {
            height: listHeight - PAGE_BOTTOM_GAP,
          },
        ]}
      >
        {renderItem({ ...info, isActive: info.index === focusedIndex })}
      </View>
    ),
    [renderItem, listHeight, focusedIndex]
  );

  const pageLength = listHeight > 0 ? listHeight - PAGE_BOTTOM_GAP : 0;
  const getItemLayout = useCallback(
    (_, index) => ({ length: pageLength, offset: pageLength * index, index }),
    [pageLength]
  );
  // A restored list waits for its height so it can open on the saved card
  // instead of rendering card 1 and jumping.
  const [restoreIndex] = useState(() => restoreTargetRef.current);
  const waitingForLayout = restoreIndex != null && pageLength === 0;

  useEffect(() => {
    if (restoreIndex == null) return undefined;
    const timer = setTimeout(() => {
      restoreTargetRef.current = null;
    }, 1500);
    return () => clearTimeout(timer);
  }, [restoreIndex]);

  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.listWrap} onLayout={onListLayout}>
        {waitingForLayout ? null : (
          <FlatList
            ref={listRef}
            data={visible}
            keyExtractor={keyExtractor}
            renderItem={renderPage}
            contentContainerStyle={contentContainerStyle}
            onContentSizeChange={onContentSizeChange}
            onScrollToIndexFailed={onScrollToIndexFailed}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            getItemLayout={pageLength > 0 ? getItemLayout : undefined}
            initialScrollIndex={restoreIndex ?? undefined}
            showsVerticalScrollIndicator
            nestedScrollEnabled
          />
        )}
      </View>

      <View style={styles.stickyFooter}>
        <View style={styles.footerRow}>
          <View style={styles.footerMain}>
            {hasMore || continueDisabled ? (
              <Pressable
                onPress={onContinue}
                disabled={continueDisabled}
                accessibilityState={{ disabled: continueDisabled }}
                style={({ pressed }) => [
                  styles.button,
                  continueDisabled && styles.buttonDisabled,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.buttonLabel} numberOfLines={1}>
                  {continueDisabled ? disabledLabel : continueLabel}
                </Text>
                <Text style={styles.buttonCount}>
                  {countLabel ?? `${visibleCount} / ${total}`}
                </Text>
              </Pressable>
            ) : total > 0 ? (
              <View style={styles.doneBox}>
                <Text style={styles.doneLabel}>{doneLabel}</Text>
                <Text style={styles.doneCount}>{countLabel ?? `${total} total`}</Text>
              </View>
            ) : null}
          </View>
          {onVocab || onCheatSheets ? (
            <View style={styles.footerSide}>
              {onVocab ? <VocabButton onPress={onVocab} /> : null}
              {onCheatSheets ? (
                <CheatSheetsButton onPress={onCheatSheets} compact />
              ) : null}
            </View>
          ) : null}
        </View>

        {onNextLesson ? (
          <Pressable
            onPress={onNextLesson}
            style={({ pressed }) => [
              styles.nextLessonButton,
              pressed && styles.nextLessonButtonPressed,
            ]}
          >
            <Text style={styles.nextLessonLabel}>{nextLessonLabel}</Text>
          </Pressable>
        ) : null}

        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
  },
  listWrap: {
    flex: 1,
  },
  page: {
    // height is set dynamically from listHeight; child cards stretch to fill it
    overflow: 'hidden',
    paddingVertical: 10,
  },
  stickyFooter: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 16,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  footerMain: {
    flex: 1,
  },
  footerSide: {
    flexBasis: '36%',
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  button: {
    backgroundColor: COLORS.surfaceDeep,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  buttonDisabled: {
    opacity: 0.5,
    shadowOpacity: 0,
    elevation: 0,
  },
  buttonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  buttonLabel: {
    color: COLORS.onPrimary,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  buttonCount: {
    color: COLORS.onPrimary,
    opacity: 0.7,
    fontSize: 13,
    fontWeight: '600',
  },
  doneBox: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  doneLabel: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  doneCount: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 4,
  },
  nextLessonButton: {
    paddingVertical: 13,
    paddingHorizontal: 28,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  nextLessonButtonPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.98 }],
  },
  nextLessonLabel: {
    color: COLORS.primary,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  note: {
    textAlign: 'center',
    color: COLORS.textMuted,
    fontSize: 11,
  },
});
