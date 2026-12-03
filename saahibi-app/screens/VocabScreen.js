import { Platform, StyleSheet, Text, View } from 'react-native';

import VocabBrowser from '../components/VocabBrowser';
import { COLORS, TEXT } from '../theme';

export default function VocabScreen({ onOpenLesson }) {
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.brand}>Vocabulary</Text>
        <Text style={styles.tag}>Every word you've met, grouped by root</Text>
      </View>
      <View style={styles.body}>
        <VocabBrowser onOpenLesson={onOpenLesson} />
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
    ...TEXT.display,
    color: COLORS.textPrimary,
    fontSize: 48,
    lineHeight: 50,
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
