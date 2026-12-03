import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { usePostHog } from 'posthog-react-native';

import ExampleCard from '../components/ExampleCard';
import { useProgress, useProgressActions } from '../components/ProgressContext';
import QuizCard from '../components/QuizCard';
import RevealList from '../components/RevealList';
import NewWordsReveal from '../components/NewWordsReveal';
import {
  CategoryBars,
  NextCard,
  ReportBanner,
  ScoreRows,
  Section,
} from '../components/ReportParts';
import { WeakAreasList } from '../components/WeakAreas';
import { useVocab, useVocabActions } from '../components/VocabContext';
import { getRuleByKey } from '../data/rules';
import { COLORS, RADII, TEXT } from '../theme';
import Tap from '../components/Tap';
import { PRACTICE_KINDS, practiceNewWords, practiceReport } from '../utils/lessonReport';
import { knownRoots, weakAreas } from '../utils/progress';
import { fetchPractice } from '../utils/quizApi';
import { fxCorrect, fxMiss, fxRound } from '../utils/quizFx';
import { buildQuestion } from '../utils/quizQuestions';

const FEATURE_LABELS = {
  case: "I'raab ending",
  feminine: 'Feminine',
  dual: 'Dual',
  plural: 'Plural',
  definite: 'Definite (ال)',
  possessive: 'Possessive pronoun',
  jarPrefix: 'Attached preposition',
};

const PRACTICE_KIND_LABELS = {
  weak: 'Weak spots',
  review: 'Review',
  new: 'New words',
  cross: 'Decoded new words',
};

const KIND_KICKERS = {
  weak: 'Weak spot',
  review: 'Review',
  new: 'New word',
  cross: 'Decode a new word',
};

function completedRuleKeys(lessons) {
  return Object.entries(lessons)
    .filter(([key, entry]) => entry?.completedAt && getRuleByKey(key))
    .map(([key]) => key);
}

/** Lemmas already in the vocab: a practice "new word" is a lemma not among them. */
function knownLemmas(entries) {
  return Object.keys(entries ?? {})
    .filter((key) => key.startsWith('lemma:'))
    .map((key) => key.slice('lemma:'.length));
}

function toVocabWords(item) {
  return (item.words ?? []).map((w) => ({
    text: w.text,
    gloss: w.gloss,
    surahId: item.surahId,
    ayahNo: item.ayahNo,
    wordNo: w.wordNo,
    grammar: { root: w.root, lemma: w.lemma, partOfSpeech: w.partOfSpeech },
  }));
}

/**
 * The Practice tab: ten questions weighted toward weak areas, with new roots
 * from finished lessons and cross-pollinated words — Quran words never shown
 * in a lesson that combine a known root with forms from separate lessons.
 */
export default function PracticeScreen({ onOpenLesson }) {
  const posthog = usePostHog();
  const { progress } = useProgress();
  const { recordAnswer, markSeen, finishPractice } = useProgressActions();
  const { recordCard } = useVocabActions();
  const { entries: vocabEntries, reduceMotion } = useVocab();
  const vocabRef = useRef(vocabEntries);
  vocabRef.current = vocabEntries;
  const [session, setSession] = useState({ status: 'loading', questions: [] });
  const [focus, setFocus] = useState({ index: 0, revealed: 1 });
  const [answers, setAnswers] = useState({});
  const [round, setRound] = useState(0);

  const completed = useMemo(() => completedRuleKeys(progress.lessons), [progress.lessons]);

  useEffect(() => {
    if (completed.length === 0) {
      setSession({ status: 'empty', questions: [] });
      return undefined;
    }
    let cancelled = false;
    setSession({ status: 'loading', questions: [] });
    setFocus({ index: 0, revealed: 1 });
    setAnswers({});
    const weak = weakAreas(progress.mastery);
    fetchPractice({
      completedRules: completed,
      knownRoots: knownRoots(progress.seen),
      knownLemmas: knownLemmas(vocabRef.current),
      weak,
      seenRefs: Object.keys(progress.seen),
      recentIds: progress.practice.recentIds,
    })
      .then((data) => {
        if (cancelled) return;
        const questions = (data.questions ?? [])
          .map((q) => ({
            ...q,
            display: buildQuestion(q.item, q.type),
          }))
          .filter((q) => q.display);
        setSession({ status: questions.length > 0 ? 'playing' : 'none', questions });
      })
      .catch((e) => {
        if (!cancelled) setSession({ status: 'error', error: e?.message ?? 'Request failed', questions: [] });
      });
    return () => {
      cancelled = true;
    };
    // A sitting is built once per round from the progress at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, completed.length]);

  // New words get their lesson example card first, then the question.
  const stream = useMemo(
    () =>
      session.questions.flatMap((q, qIndex) => {
        const quiz = { key: `${round}:q:${qIndex}`, kind: 'quiz', qIndex };
        return q.kind === 'new'
          ? [{ key: `${round}:c:${qIndex}`, kind: 'card', qIndex }, quiz]
          : [quiz];
      }),
    [session.questions, round]
  );
  const lastRevealed = stream[focus.revealed - 1];
  const continueDisabled =
    lastRevealed?.kind === 'quiz' && !answers[lastRevealed.qIndex];
  const allAnswered =
    session.questions.length > 0 &&
    Object.keys(answers).length >= session.questions.length;
  const focusedQuestion = stream[focus.index]?.qIndex ?? 0;
  const nextEntry = stream[focus.revealed];

  const onAnswer = useCallback(
    (qIndex, chosen) => {
      const current = session.questions[qIndex];
      if (!current || answers[qIndex]) return;
      const correct = chosen === current.display.correctIndex;
      if (correct) fxCorrect();
      else fxMiss();
      setAnswers((a) => ({ ...a, [qIndex]: { chosen, correct } }));
      recordAnswer(
        {
          type: current.type,
          item: current.item,
          rule: current.display.rule,
          chosen: current.display.options[chosen],
          correctText: current.display.options[current.display.correctIndex],
          word: current.display.arabic,
          lessonKey: current.item.ruleKey,
        },
        correct
      );
      if (current.kind === 'new' || current.kind === 'cross') {
        markSeen([{ phraseRef: current.item.phraseRef, root: current.item.root }]);
      }
      // New words are collected by their example card, as in lessons.
      if (current.kind === 'cross') {
        recordCard(toVocabWords(current.item), { ruleKey: current.item.relatedRules?.[0] });
      }
      posthog?.capture('quiz_answered', {
        context: 'practice',
        kind: current.kind,
        type: current.type,
        correct,
        dimension: current.display.rule?.dimension ?? null,
      });
    },
    [session.questions, answers, recordAnswer, markSeen, recordCard, posthog]
  );

  const onFinish = useCallback(() => {
    fxRound();
    const score = Object.values(answers).filter((a) => a.correct).length;
    finishPractice(session.questions.map((q) => q.item.id));
    posthog?.capture('practice_completed', {
      questions: session.questions.length,
      correct: score,
      new_words: session.questions.filter((q) => q.kind === 'new').length,
      cross_words: session.questions.filter((q) => q.kind === 'cross').length,
      new_word_tiles: practiceNewWords(session.questions, vocabRef.current).length,
    });
    setSession((s) => ({ ...s, status: 'done' }));
  }, [session.questions, answers, finishPractice, posthog]);

  const onProgress = useCallback(({ index, revealed }) => {
    setFocus((f) => (f.index === index && f.revealed === revealed ? f : { index, revealed }));
  }, []);

  const keyExtractor = useCallback((entry) => entry.key, []);

  const renderEntry = useCallback(
    ({ item: entry, isActive }) => {
      const q = session.questions[entry.qIndex];
      if (!q) return null;
      if (entry.kind === 'card') {
        return (
          <View style={styles.cardWrap}>
            <ExampleCard
              surahId={q.item.surahId}
              ayahNo={q.item.ayahNo}
              words={q.item.words.map((w) => ({ wordNo: w.wordNo, text: w.text }))}
              translations={q.item.words.map((w) => w.gloss ?? null)}
              phraseRef={q.item.phraseRef}
              ruleKey={q.item.relatedRules?.[0]}
              active={isActive}
              autoPlay={isActive}
            />
            <View style={styles.newTag} pointerEvents="none">
              <Text style={styles.newTagText}>New word</Text>
            </View>
          </View>
        );
      }
      const answered = answers[entry.qIndex] ?? null;
      const crossNote =
        q.kind === 'cross' && answered ? (
          <View style={styles.crossNote}>
            <Text style={styles.crossTitle}>You were never shown this word.</Text>
            <Text style={styles.crossBody}>
              You decoded it from its root
              {q.item.rootGloss ? ` (${q.item.rootGloss})` : ''} and what you learned
              about:{' '}
              {q.item.features
                .filter((f) => f !== 'case')
                .map((f) => FEATURE_LABELS[f] ?? f)
                .join(', ')}
              .
            </Text>
          </View>
        ) : null;
      return (
        <View style={styles.cardWrap}>
          <QuizCard
            question={q.display}
            item={q.item}
            answered={answered}
            onAnswer={(chosen) => onAnswer(entry.qIndex, chosen)}
            kicker={KIND_KICKERS[q.kind] ?? 'Practice'}
            badge={q.kind === 'cross' ? 'Never shown' : null}
            footer={crossNote}
          />
        </View>
      );
    },
    [session.questions, answers, onAnswer]
  );

  const restart = useCallback(() => setRound((r) => r + 1), []);

  const done = session.status === 'done';
  const report = useMemo(
    () => (done ? practiceReport(session.questions, answers) : null),
    [done, session.questions, answers]
  );
  const newWords = useMemo(
    () => (done ? practiceNewWords(session.questions, vocabEntries) : []),
    [done, session.questions, vocabEntries]
  );

  let content;
  if (session.status === 'loading') {
    content = (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.hint}>Building your practice…</Text>
      </View>
    );
  } else if (session.status === 'empty' || session.status === 'none') {
    content = (
      <View style={styles.centered}>
        <Text style={styles.emptyTitle}>
          {session.status === 'empty' ? 'Practice opens after your first lesson' : 'Nothing to practise yet'}
        </Text>
        <Text style={styles.hint}>
          Complete a lesson, including its quick checks, and practice will quiz you on what you learned.
        </Text>
      </View>
    );
  } else if (session.status === 'error') {
    content = (
      <View style={styles.centered}>
        <Text style={styles.error}>{session.error}</Text>
        <Tap onPress={restart} style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
          <Text style={styles.primaryText}>Try again</Text>
        </Tap>
      </View>
    );
  } else if (done) {
    const missed = report.correct < report.total;
    content = (
      <ScrollView contentContainerStyle={styles.results} showsVerticalScrollIndicator={false}>
        <ReportBanner
          eyebrow="Practice round"
          headline="Practice complete"
          simpleTitle={`${report.correct} of ${report.total} right`}
        />

        <NewWordsReveal title="New words" words={newWords} reduceMotion={reduceMotion} />

        <Section title="How you did">
          <CategoryBars byType={report.byType} details={report.answersByType} />
          {missed ? (
            <Text style={styles.reportNote}>
              Tap a row to see your answers. Missed words are waiting in Vocab → Weak.
            </Text>
          ) : (
            <Text style={styles.reportNoteGood}>A perfect round. Tap a row to see your answers.</Text>
          )}
        </Section>

        <Section title="By question">
          <ScoreRows
            rows={PRACTICE_KINDS.map((kind) => ({
              key: kind,
              label: PRACTICE_KIND_LABELS[kind],
              ...report.byKind[kind],
            }))}
            details={report.answersByKind}
          />
        </Section>

        <Text style={styles.resultsSub}>Still to work on</Text>
        <WeakAreasList mastery={progress.mastery} onOpenLesson={onOpenLesson} />

        <NextCard
          eyebrow="Up next"
          title="Another round"
          body="Ten new questions, starting with your weak spots."
          buttonLabel="Practice again →"
          onPress={restart}
        />
      </ScrollView>
    );
  } else if (stream.length > 0) {
    content = (
      <View style={styles.play}>
        <View style={styles.dots}>
          {session.questions.map((q, i) => (
            <View
              key={`${q.item.id}-${i}`}
              style={[
                styles.dot,
                i === focusedQuestion && styles.dotCurrent,
                answers[i]?.correct === true && styles.dotRight,
                answers[i]?.correct === false && styles.dotWrong,
              ]}
            />
          ))}
        </View>
        <RevealList
          key={round}
          data={stream}
          keyExtractor={keyExtractor}
          renderItem={renderEntry}
          onProgress={onProgress}
          continueLabel={nextEntry?.kind === 'card' ? 'New word →' : 'Next →'}
          continueDisabled={continueDisabled}
          disabledLabel="Choose an answer"
          countLabel={`${Math.min(focusedQuestion + 1, session.questions.length)} / ${session.questions.length}`}
          doneLabel={allAnswered ? 'All done' : 'Answer to finish'}
          onNextLesson={allAnswered ? onFinish : null}
          nextLessonLabel="Finish"
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Practice</Text>
        <Text style={styles.sub}>Your weak spots first, plus new words from the Quran</Text>
      </View>
      {content}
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
    paddingHorizontal: 24,
    paddingBottom: 12,
    paddingRight: 112,
  },
  title: {
    ...TEXT.display,
    color: COLORS.textPrimary,
    fontSize: 48,
    lineHeight: 50,
  },
  sub: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  hint: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  error: {
    color: COLORS.danger,
    fontSize: 15,
    textAlign: 'center',
  },
  play: {
    flex: 1,
    gap: 4,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.border,
  },
  dotCurrent: {
    backgroundColor: COLORS.primary,
  },
  dotRight: {
    backgroundColor: COLORS.accent,
  },
  dotWrong: {
    backgroundColor: COLORS.root,
  },
  cardWrap: {
    flex: 1,
    paddingHorizontal: 16,
  },
  newTag: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  newTagText: {
    ...TEXT.kicker,
    color: COLORS.onAccent,
    fontSize: 13,
    letterSpacing: 0.6,
  },
  primary: {
    backgroundColor: COLORS.surfaceDeep,
    borderRadius: RADII.pill,
    paddingVertical: 14,
    paddingHorizontal: 24,
    alignItems: 'center',
    alignSelf: 'stretch',
  },
  pressed: {
  },
  primaryText: {
    ...TEXT.kicker,
    color: COLORS.onPrimary,
    fontSize: 18,
    letterSpacing: 0.8,
  },
  crossNote: {
    marginTop: 14,
    padding: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.primarySoft,
    gap: 4,
  },
  crossTitle: {
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  crossBody: {
    color: COLORS.textPrimary,
    fontSize: 13,
  },
  results: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  resultsSub: {
    ...TEXT.kicker,
    color: COLORS.textSecondary,
    fontSize: 13,
    letterSpacing: 1,
    marginTop: 24,
    marginBottom: 8,
  },
  reportNote: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  reportNoteGood: {
    color: COLORS.strong,
    fontSize: 13,
    fontWeight: '700',
  },
});
