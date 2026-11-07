import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@saahibi/grammar_chips_seen';

/** Labels of grammar chips the learner has already been introduced to. */
export async function loadSeenChipLabels() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveSeenChipLabels(labels) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(labels));
}
