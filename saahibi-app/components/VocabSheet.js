import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { COLORS, RADII, TEXT } from '../theme';
import Tap from './Tap';
import VocabBrowser from './VocabBrowser';

const OPEN_SPRING = { friction: 9, tension: 60, useNativeDriver: true };
const CLOSE_DURATION = 200;
const SLIDE_DISTANCE = 640;

/**
 * Bottom sheet with the learner's vocabulary, shown over the lesson so their
 * place in the examples is kept. An absolute overlay rather than a Modal for
 * the same reason as CheatSheetPicker: only one native Modal may be in play.
 * Back is handled by App.goBack, so an open root page closes before the sheet.
 */
export default function VocabSheet({ visible, onClose, onOpenLesson }) {
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.spring(progress, { toValue: 1, ...OPEN_SPRING }).start();
      return undefined;
    }
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: CLOSE_DURATION,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setMounted(false);
    });
    return () => anim.stop();
  }, [visible, progress]);

  if (!mounted) return null;

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [SLIDE_DISTANCE, 0],
  });
  const backdropOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.42],
  });

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>

      <Animated.View style={[styles.panel, { transform: [{ translateY }] }]}>
        <View style={styles.handle} />
        <View style={styles.titleRow}>
          <View style={styles.titles}>
            <Text style={styles.title}>Vocabulary</Text>
            <Text style={styles.tag}>Words you've met, grouped by root</Text>
          </View>
          <Tap
            onPress={onClose}
            hitSlop={10}
            style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
            accessibilityRole="button"
            accessibilityLabel="Close vocabulary"
          >
            <Text style={styles.closeText}>Done</Text>
          </Tap>
        </View>

        <View style={styles.body}>
          <VocabBrowser onOpenLesson={onOpenLesson} />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 60,
    elevation: 24,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.shadow,
  },
  panel: {
    height: '90%',
    backgroundColor: COLORS.background,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    paddingTop: 10,
    paddingHorizontal: 16,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 25,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
    marginBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  titles: {
    flex: 1,
  },
  title: {
    ...TEXT.title,
    color: COLORS.primary,
    fontSize: 22,
  },
  tag: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  close: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  closePressed: {
  },
  closeText: {
    ...TEXT.kicker,
    color: COLORS.textPrimary,
    fontSize: 15,
    letterSpacing: 0.8,
  },
  body: {
    flex: 1,
    paddingBottom: 16,
  },
});
