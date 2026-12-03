import { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

import { rootInsight } from '../utils/progress';
import { groupByRoot } from '../utils/vocab';
import { useProgress } from './ProgressContext';
import { useVocab } from './VocabContext';
import VocabRootDetail from './VocabRootDetail';
import VocabRootGrid from './VocabRootGrid';

const FADE_MS = 180;

/**
 * The learner's vocab: a root grid, or one root's words as example cards.
 * Shared by the lesson bottom sheet and the hub Vocab tab. Weak roots,
 * structures and rules from quiz answers are flagged throughout.
 */
export default function VocabBrowser({ onOpenLesson }) {
  const { entries, sessionKeys } = useVocab();
  const { progress } = useProgress();
  const groups = useMemo(() => groupByRoot(entries), [entries]);
  const insights = useMemo(() => {
    const out = {};
    for (const g of groups) if (g.root) out[g.root] = rootInsight(progress.mastery, g.root);
    return out;
  }, [groups, progress.mastery]);
  const [openKey, setOpenKey] = useState(null);
  const [filter, setFilter] = useState('all');
  const fade = useRef(new Animated.Value(1)).current;

  const openGroup = useMemo(
    () => (openKey ? groups.find((g) => g.key === openKey) ?? null : null),
    [groups, openKey]
  );

  const switchTo = useCallback(
    (key) => {
      fade.stopAnimation();
      Animated.timing(fade, {
        toValue: 0,
        duration: FADE_MS / 2,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start(() => {
        setOpenKey(key);
        Animated.timing(fade, {
          toValue: 1,
          duration: FADE_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start();
      });
    },
    [fade]
  );

  const onOpen = useCallback((key) => switchTo(key), [switchTo]);
  // VocabRootDetail owns back while it is open (meanings panel, then grid).
  const onClose = useCallback(() => switchTo(null), [switchTo]);

  return (
    <Animated.View style={[styles.root, { opacity: fade }]}>
      {openGroup ? (
        <VocabRootDetail
          group={openGroup}
          onBack={onClose}
          insight={openGroup.root ? insights[openGroup.root] : null}
          onOpenLesson={onOpenLesson}
        />
      ) : (
        <VocabRootGrid
          groups={groups}
          sessionKeys={sessionKeys}
          onOpenGroup={onOpen}
          mastery={progress.mastery}
          insights={insights}
          filter={filter}
          onFilterChange={setFilter}
          onOpenLesson={onOpenLesson}
        />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
