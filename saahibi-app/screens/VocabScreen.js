import { Platform, StyleSheet, Text, View } from 'react-native';

import VocabBrowser from '../components/VocabBrowser';
import { COLORS } from '../theme';

export default function VocabScreen({ onPractice }) {
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.brand}>Vocabulary</Text>
        <Text style={styles.tag}>Every word you've met, grouped by root</Text>
      </View>
      <View style={styles.body}>
        <VocabBrowser onPractice={onPractice} />
      </View>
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
    paddingBottom: 16,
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
  body: {
    flex: 1,
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
});
