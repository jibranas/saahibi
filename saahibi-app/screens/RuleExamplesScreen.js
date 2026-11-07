import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import ExampleCard from '../components/ExampleCard';
import LessonStream from '../components/LessonStream';
import PatternCard from '../components/PatternCard';
import { getLessonIntro } from '../data/rules';
import { COLORS } from '../theme';
import { getApiBaseUrl } from '../utils/api';
import {
  fetchRuleExamples,
  peekRuleExamples,
  prefetchRuleExamples,
} from '../utils/ruleExamples';

/** Cards without a server phraseRef (forged examples) still need a stable identity. */
function withPhraseRef(example, index, prefix) {
  if (example.phraseRef) return example;
  const wordNo = example.words?.[0]?.wordNo ?? 'w';
  return {
    ...example,
    syntheticRef: true,
    phraseRef: example.noQuranExample
      ? `${prefix}forged:${example.lemma ?? 'x'}-${example.case ?? 'c'}-${index}`
      : `${prefix}${example.surahId}-${example.ayahNo}-${wordNo}-${index}`,
  };
}

function sameRef(example, word, candidate) {
  return (
    candidate?.wordNo != null &&
    Number(candidate.wordNo) === Number(word?.wordNo) &&
    Number(candidate.surahId ?? example.surahId) === Number(example.surahId) &&
    Number(candidate.ayahNo ?? example.ayahNo) === Number(example.ayahNo)
  );
}

function translationFromPattern(example, word, pattern) {
  if (!pattern || typeof pattern !== 'object') return null;

  for (const candidate of Object.values(pattern)) {
    if (
      candidate &&
      typeof candidate === 'object' &&
      !Array.isArray(candidate) &&
      sameRef(example, word, candidate)
    ) {
      return candidate.translations ?? null;
    }
  }

  return null;
}

/**
 * Normalize the different legacy API response shapes into ExampleCard's
 * index-aligned translation contract. A single word receives one translation;
 * a phrase receives one entry per word, in the same order as `words`.
 */
function withNormalizedTranslations(example, pattern) {
  if (example.translations != null) return example;

  const words = Array.isArray(example.words) ? example.words : [];
  const translations = words.map(
    (word) =>
      word?.translations ??
      translationFromPattern(example, word, pattern) ??
      null
  );

  return {
    ...example,
    translations: words.length === 1 ? translations[0] : translations,
  };
}

function normalizeExamples(examples, patterns, prefix) {
  const list = Array.isArray(examples) ? examples : [];
  const aligned = Array.isArray(patterns) ? patterns : [];
  return list.map((example, index) =>
    withPhraseRef(withNormalizedTranslations(example, aligned[index]), index, prefix)
  );
}

function loadedState(data) {
  return {
    loading: false,
    error: null,
    examples: normalizeExamples(data.examples, data.patterns, ''),
    reserve: normalizeExamples(data.reserve, data.reservePatterns, 'reserve:'),
    meta: {
      total: data.totalMatches ?? data.totalPatterns ?? null,
      scanned: data.scannedSegments ?? null,
    },
  };
}

const LOADING_STATE = { loading: true, error: null, examples: [], reserve: [], meta: null };

/**
 * Generic screen for any backend route returning `{ examples: [{ surahId,
 * ayahNo, words: [{ wordNo }], text?, translations? }, ...] }`.
 *
 * `nextEndpoint` is warmed in the background so tapping through to the next
 * lesson doesn't wait on a request.
 */
export default function RuleExamplesScreen({
  rule,
  header,
  onNextLesson,
  nextEndpoint,
  onCheatSheets,
  onVocab,
}) {
  // A lesson prefetched from its intro screen is already here, so it renders
  // on the first frame with no loading state at all.
  const [state, setState] = useState(() => {
    const cached = peekRuleExamples(rule.endpoint);
    return cached ? loadedState(cached) : LOADING_STATE;
  });
  const { examples, reserve, error, loading, meta } = state;
  const [ruleExpanded, setRuleExpanded] = useState(false);

  useEffect(() => {
    if (peekRuleExamples(rule.endpoint)) return undefined;

    let cancelled = false;
    fetchRuleExamples(rule.endpoint)
      .then((data) => {
        if (!cancelled) setState(loadedState(data));
      })
      .catch((e) => {
        if (cancelled) return;
        setState({
          loading: false,
          error: e.message ?? 'Request failed',
          examples: [],
          reserve: [],
          meta: null,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [rule.endpoint]);

  useEffect(() => {
    if (nextEndpoint) prefetchRuleExamples(nextEndpoint);
  }, [nextEndpoint]);

  const renderCard = useCallback(
    (item, isActive) => {
      const words = item.words ?? [];
      const forged = Boolean(item.noQuranExample);
      const forgedGrammar = forged
        ? {
            partOfSpeech: 'N',
            number: 2,
            nominalCase: item.case ?? null,
            nominalState: 'INDEF',
            gender: item.gender ?? null,
          }
        : null;
      return (
        <ExampleCard
          surahId={item.surahId}
          ayahNo={item.ayahNo}
          words={words.map((w) => ({
            wordNo: w?.wordNo,
            text: words.length === 1 ? item.text ?? w?.text : w?.text,
            grammar: forgedGrammar ?? w?.grammar,
            role: w?.role,
          }))}
          translations={item.translations}
          occurrenceCount={item.occurrenceCount}
          phraseRef={item.syntheticRef ? undefined : item.phraseRef}
          ruleKey={rule.key}
          noQuranExample={forged}
          autoPlay={!forged}
          disableAudio={rule.key === 'single-word-harf'}
          active={isActive}
        />
      );
    },
    [rule.key]
  );

  const onAdvance = useCallback(() => {
    setRuleExpanded(false);
  }, []);

  // Repeated phrases are collapsed into one card, so the count is of distinct
  // phrases rather than of raw matches.
  const note =
    meta?.total != null
      ? `${examples.length} phrases · ${meta.total} matches`
      : `${examples.length} phrases`;

  let content;
  if (loading) {
    content = (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.hint}>Loading examples…</Text>
      </View>
    );
  } else if (error) {
    content = (
      <View style={styles.centered}>
        <Text style={styles.error}>{error}</Text>
        <Text style={styles.hint}>API: {getApiBaseUrl()}</Text>
      </View>
    );
  } else if (examples.length === 0) {
    content = (
      <View style={styles.centered}>
        <Text style={styles.empty}>No examples found.</Text>
        <Text style={styles.hint}>API: {getApiBaseUrl()}</Text>
      </View>
    );
  } else {
    content = (
      <LessonStream
        rule={rule}
        cards={examples}
        reserveCards={reserve}
        renderCard={renderCard}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        onAdvance={onAdvance}
        onNextLesson={onNextLesson}
        onCheatSheets={onCheatSheets}
        onVocab={onVocab}
        note={note}
      />
    );
  }

  // The rule card comes from local data, so it renders straight away and stays
  // put once the examples arrive rather than replacing a full-screen spinner.
  return (
    <View style={styles.body}>
      {header}
      <View style={styles.introWrap}>
        <PatternCard
          intro={getLessonIntro(rule.key)}
          body={rule.rule}
          expanded={ruleExpanded}
          onToggleExpanded={() => setRuleExpanded((e) => !e)}
          overlayDetails
        />
      </View>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingTop: 52,
    paddingBottom: 4,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  introWrap: {
    paddingHorizontal: 16,
    paddingTop: 8,
    zIndex: 20,
    elevation: 20,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 12,
  },
  error: {
    fontSize: 16,
    color: COLORS.danger,
    textAlign: 'center',
    marginBottom: 12,
  },
  empty: {
    fontSize: 16,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  hint: {
    marginTop: 16,
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
});
