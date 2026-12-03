import { useCallback, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { COLORS, RADII, TEXT } from '../theme';
import { useInlineQuiz } from '../utils/useInlineQuiz';
import QuizCard from './QuizCard';
import RevealList from './RevealList';

/**
 * A lesson's example cards with inline quizzes woven in (see
 * `utils/inlineQuiz.js`). `renderCard(card, isActive)` draws one example;
 * `cards` are the lesson's shown cards and `reserveCards` the extra roots the
 * quiz can bring in. The "Finish lesson" button only appears once the lesson
 * is complete.
 */
export default function LessonStream({
  rule,
  cards,
  reserveCards,
  renderCard,
  onAdvance,
  onNextLesson,
  onCheatSheets,
  onVocab,
  note,
  style,
  contentContainerStyle,
}) {
  const quiz = useInlineQuiz({ ruleKey: rule.key, cards, reserveCards });
  const { stream, revealed, items, answer } = quiz;

  const cardsByRef = useMemo(() => {
    const map = new Map();
    for (const card of [...cards, ...reserveCards]) map.set(card.phraseRef, card);
    return map;
  }, [cards, reserveCards]);

  const renderItem = useCallback(
    ({ item: entry, index, isActive }) => {
      if (entry.kind === 'quiz') {
        return (
          <QuizCard
            question={entry}
            item={items?.[entry.ref]}
            answered={entry.answered}
            onAnswer={(chosen) => answer(index, chosen)}
            badge={entry.followUp ? 'Review' : null}
            missNote="You'll get another question like this soon."
          />
        );
      }
      const card = cardsByRef.get(entry.ref);
      if (!card) return null;
      if (!entry.reserve) return renderCard(card, isActive);
      return (
        <View style={styles.reserveWrap}>
          {renderCard(card, isActive)}
          <View style={styles.reserveTag} pointerEvents="none">
            <Text style={styles.reserveTagText}>New word for practice</Text>
          </View>
        </View>
      );
    },
    [items, answer, cardsByRef, renderCard]
  );

  const keyExtractor = useCallback((entry) => entry.key, []);

  if (!quiz.ready) return null;

  // Reserve cards are words brought in after a miss. They count too, so the
  // button grows past the original lesson length instead of sticking at 30/30.
  const lessonCardTotal = stream.filter((e) => e.kind === 'card').length;
  const lessonCardsSeen = stream
    .slice(0, revealed)
    .filter((e) => e.kind === 'card').length;
  const nextEntry = stream[revealed];
  const continueLabel =
    nextEntry?.kind === 'quiz'
      ? 'Quick check →'
      : nextEntry?.reserve
        ? 'New word →'
        : 'Next example →';

  let doneLabel;
  if (quiz.complete) doneLabel = 'Lesson complete. Finish to see how you did.';
  else if (quiz.itemsError && !items) doneLabel = 'Quiz unavailable. Check your connection.';
  else if (!items) doneLabel = 'Loading the quiz…';
  else if (quiz.required.length === 0) doneLabel = "You've reached the end of this lesson.";
  else doneLabel = 'Pass the quick checks to finish this lesson.';

  const pendingCount = quiz.pendingTypes.length;
  const quizNote =
    pendingCount > 0 ? `${pendingCount} ${pendingCount === 1 ? 'area' : 'areas'} to review` : null;

  return (
    <RevealList
      style={style}
      data={stream}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      contentContainerStyle={contentContainerStyle}
      onAdvance={onAdvance}
      onNextLesson={quiz.complete ? onNextLesson : null}
      nextLessonLabel="Finish lesson →"
      onCheatSheets={onCheatSheets}
      onVocab={onVocab}
      note={[note, quizNote].filter(Boolean).join(' · ')}
      initialIndex={quiz.initialIndex}
      initialRevealed={quiz.initialRevealed}
      onProgress={quiz.onProgress}
      continueLabel={continueLabel}
      continueDisabled={quiz.continueDisabled}
      countLabel={`${lessonCardsSeen} / ${lessonCardTotal}`}
      doneLabel={doneLabel}
    />
  );
}

const styles = StyleSheet.create({
  reserveWrap: {
    flex: 1,
  },
  reserveTag: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  reserveTagText: {
    ...TEXT.kicker,
    color: COLORS.onAccent,
    fontSize: 13,
    letterSpacing: 0.6,
  },
});
