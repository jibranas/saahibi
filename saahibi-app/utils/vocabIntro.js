import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@saahibi/vocab_intro_seen';

export async function loadVocabIntroSeen() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw === '1';
  } catch {
    return false;
  }
}

export async function saveVocabIntroSeen() {
  await AsyncStorage.setItem(STORAGE_KEY, '1');
}

const FORM_UNLOCK_KEY = '@saahibi/form_unlock_intro_seen';

export async function loadFormUnlockIntroSeen() {
  try {
    const raw = await AsyncStorage.getItem(FORM_UNLOCK_KEY);
    return raw === '1';
  } catch {
    return false;
  }
}

export async function saveFormUnlockIntroSeen() {
  await AsyncStorage.setItem(FORM_UNLOCK_KEY, '1');
}
