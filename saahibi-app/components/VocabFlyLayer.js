import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { COLORS, RADII } from '../theme';
import ArabicWord from './ArabicWord';
import { useVocab, useVocabActions } from './VocabContext';

const FLIGHT_MS = 520;
const BOX_WIDTH = 240;
const BOX_HEIGHT = 84;
const LIFT = 56;

function Flight({ flight, onLanded }) {
  const progressX = useRef(new Animated.Value(0)).current;
  const progressY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.parallel([
      Animated.timing(progressX, {
        toValue: 1,
        duration: FLIGHT_MS,
        delay: flight.delay,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(progressY, {
        toValue: 1,
        duration: FLIGHT_MS,
        delay: flight.delay,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    anim.start(() => onLanded(flight.id));
    return () => anim.stop();
  }, [flight, progressX, progressY, onLanded]);

  const { from, to } = flight;
  const translateX = progressX.interpolate({
    inputRange: [0, 1],
    outputRange: [from.x - BOX_WIDTH / 2, to.x - BOX_WIDTH / 2],
  });
  // Straight-line drop plus a hump driven by the horizontal progress, which
  // together trace an arc up and over into the button.
  const baseY = progressY.interpolate({
    inputRange: [0, 1],
    outputRange: [from.y - BOX_HEIGHT / 2, to.y - BOX_HEIGHT / 2],
  });
  const lift = progressX.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, -LIFT * 0.75, -LIFT, -LIFT * 0.6, 0],
  });
  const scale = progressX.interpolate({
    inputRange: [0, 0.12, 1],
    outputRange: [1, 1.12, 0.35],
  });
  const opacity = progressX.interpolate({
    inputRange: [0, 0.05, 0.8, 1],
    outputRange: [0, 1, 1, 0],
  });
  const chipOpacity = progressX.interpolate({
    inputRange: [0, 0.15, 1],
    outputRange: [0, 1, 1],
  });

  return (
    <Animated.View
      style={[
        styles.box,
        {
          opacity,
          transform: [
            { translateX },
            { translateY: Animated.add(baseY, lift) },
            { scale },
          ],
        },
      ]}
    >
      <Animated.View style={[styles.chip, { opacity: chipOpacity }]}>
        <ArabicWord
          text={flight.entry.text}
          root={flight.entry.root}
          partOfSpeech={flight.entry.partOfSpeech}
          fontSize={30}
        />
      </Animated.View>
    </Animated.View>
  );
}

/** Full-screen, touch-transparent layer that draws words flying into vocab. */
export default function VocabFlyLayer() {
  const { flights } = useVocab();
  const { landFlight } = useVocabActions();

  if (flights.length === 0) return null;

  return (
    <View style={styles.root} pointerEvents="none">
      {flights.map((flight) => (
        <Flight key={flight.id} flight={flight} onLanded={landFlight} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
    elevation: 40,
  },
  box: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: BOX_WIDTH,
    height: BOX_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accent,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 6,
  },
});
