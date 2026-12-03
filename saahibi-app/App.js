import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { setAudioModeAsync } from 'expo-audio';
import { useFonts } from 'expo-font';
import { PostHogProvider, usePostHog } from 'posthog-react-native';

import CheatSheetPicker from './components/CheatSheetPicker';
import CheatSheetViewer from './components/CheatSheetViewer';
import CheatCardIntro from './components/CheatCardIntro';
import PracticeIntro from './components/PracticeIntro';
import FeedbackCoachmark from './components/FeedbackCoachmark';
import FeedbackModal from './components/FeedbackModal';
import HubTabBar from './components/HubTabBar';
import {
  useVocab,
  useVocabActions,
  VocabProvider,
} from './components/VocabContext';
import VocabFlyLayer from './components/VocabFlyLayer';
import VocabIntro from './components/VocabIntro';
import GrammarChipIntro from './components/GrammarChipIntro';
import {
  GrammarChipIntroProvider,
  useChipIntro,
  useChipIntroActions,
} from './components/GrammarChipIntroContext';
import VocabSheet from './components/VocabSheet';
import {
  CHAPTERS,
  CHEAT_CARD_UNLOCKS,
  getChapterForRule,
  getNextLessonKey,
  isVocabUnlocked,
} from './data/chapters';
import { CHEAT_SHEETS, getCheatSheetByKey } from './data/cheatSheets';
import { getRuleByKey } from './data/rules';
import ChapterScreen from './screens/ChapterScreen';
import CheatSheetsScreen from './screens/CheatSheetsScreen';
import HomeScreen from './screens/HomeScreen';
import ChapterReportScreen from './screens/ChapterReportScreen';
import LessonIntroScreen from './screens/LessonIntroScreen';
import LessonReportScreen from './screens/LessonReportScreen';
import MawsufSifahScreen from './screens/MawsufSifahScreen';
import RuleExamplesScreen from './screens/RuleExamplesScreen';
import PracticeScreen from './screens/PracticeScreen';
import VocabScreen from './screens/VocabScreen';
import WelcomeScreen from './screens/WelcomeScreen';
import Tap from './components/Tap';
import { COLORS, FONTS, RADII, TEXT } from './theme';
import { getApiBaseUrl } from './utils/api';
import { useEdgeBackPanResponder } from './utils/edgeBackSwipe';
import { consumeExampleCardBack } from './utils/exampleCardBack';
import { consumeVocabBack } from './utils/vocabBack';
import {
  identifyBetaUser,
  loadBetaProfile,
  saveBetaProfile,
} from './utils/betaProfile';
import {
  getHiddenChapterKeys,
  getHiddenRuleKeys,
  refreshContentVisibility,
} from './utils/contentVisibility';
import { initCurriculum } from './utils/curriculum';
import {
  loadFeedbackCoachmarkSeen,
  saveFeedbackCoachmarkSeen,
} from './utils/feedbackCoachmark';
import {
  loadCheatCardIntroSeen,
  saveCheatCardIntroSeen,
} from './utils/cheatCardIntro';
import { loadPracticeIntroSeen, savePracticeIntroSeen } from './utils/practiceIntro';
import {
  loadCollectedSheetKeys,
  saveCollectedSheetKeys,
} from './utils/sheetsUnlock';
import {
  POSTHOG_API_KEY,
  posthogOptions,
  screenAnalytics,
} from './utils/posthog';
import { clearRuleExamplesCache } from './utils/ruleExamples';
import { nextChapterAfter, nextStep } from './utils/lessonReport';
import {
  ProgressProvider,
  useProgress,
} from './components/ProgressContext';
import { buildLocks, isLessonUnlocked } from './utils/locks';

export { getApiBaseUrl };

const FONT_WAIT_MS = 1500;

function sameKeys(a, b) {
  if (a.size !== b.size) return false;
  for (const key of a) if (!b.has(key)) return false;
  return true;
}

function isLessonOpenable(ruleKey, hiddenRuleKeys, hiddenChapterKeys) {
  const rule = getRuleByKey(ruleKey);
  const chapter = getChapterForRule(ruleKey);
  if (!rule || !chapter) return false;
  return !hiddenRuleKeys.has(ruleKey) && !hiddenChapterKeys.has(chapter.key);
}

/**
 * Home's resume card: the last lesson's saved card, or — once that lesson is
 * finished — the lesson after it. Null when there's nothing to resume.
 */
function buildHomeResume({ progress, locks, hiddenRuleKeys, hiddenChapterKeys, onOpen }) {
  const lastKey = progress.lastRuleKey;
  if (!lastKey || !isLessonOpenable(lastKey, hiddenRuleKeys, hiddenChapterKeys)) {
    return null;
  }
  const saved = progress.lessons[lastKey];
  let resume;
  if (saved && !saved.completedAt) {
    if (getRuleByKey(lastKey).status !== 'available') return null;
    resume = {
      mode: 'continue',
      ruleKey: lastKey,
      index: saved.index,
      revealed: saved.revealed,
      total: saved.total,
    };
  } else {
    const nextKey = getNextLessonKey(lastKey, hiddenRuleKeys, hiddenChapterKeys);
    if (
      !nextKey ||
      !isLessonOpenable(nextKey, hiddenRuleKeys, hiddenChapterKeys) ||
      !isLessonUnlocked(locks, nextKey)
    ) {
      return null;
    }
    resume = { mode: 'next', ruleKey: nextKey };
  }
  const rule = getRuleByKey(resume.ruleKey);
  const chapter = getChapterForRule(resume.ruleKey);
  return {
    ...resume,
    title: rule.simpleTitle ?? rule.title,
    chapterNo:
      CHAPTERS.filter((c) => !hiddenChapterKeys.has(c.key)).findIndex(
        (c) => c.key === chapter.key
      ) + 1,
    onPress: () => onOpen(resume),
  };
}

function HeaderButton({ label, onPress }) {
  return (
    <Tap onPress={onPress} style={styles.headerButton} hitSlop={8}>
      <Text style={styles.headerButtonText} numberOfLines={1}>
        {label}
      </Text>
    </Tap>
  );
}

function AppHeader({ title, left, right }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerSide}>{left}</View>
      <View style={styles.headerTitleWrap}>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={[styles.headerSide, styles.headerSideRight]}>{right}</View>
    </View>
  );
}

function UnknownRuleScreen({ ruleKey, onBack }) {
  return (
    <View style={styles.screenBody}>
      <AppHeader
        title="Unknown lesson"
        left={<HeaderButton label="← Back" onPress={onBack} />}
      />
      <View style={styles.centered}>
        <Text style={styles.empty}>Lesson "{ruleKey}" not found.</Text>
      </View>
    </View>
  );
}

function PendingRuleScreen({ rule, onBack }) {
  return (
    <View style={styles.screenBody}>
      <AppHeader
        title={rule.simpleTitle ?? rule.title}
        left={<HeaderButton label="← Back" onPress={onBack} />}
      />
      <View style={styles.centered}>
        <Text style={styles.empty}>Coming soon.</Text>
        <Text style={styles.hint}>{rule.rule}</Text>
      </View>
    </View>
  );
}

function LockedRuleScreen({ rule, onBack }) {
  return (
    <View style={styles.screenBody}>
      <AppHeader
        title={rule.simpleTitle ?? rule.title}
        left={<HeaderButton label="← Back" onPress={onBack} />}
      />
      <View style={styles.centered}>
        <Text style={styles.empty}>This lesson is locked.</Text>
        <Text style={styles.hint}>
          Complete the previous lesson, including its quizzes, to unlock it.
        </Text>
      </View>
    </View>
  );
}

/**
 * Navigation is a simple string state machine:
 *   'welcome' → 'home' | 'cheatsheets' → 'chapter:<chapterKey>' → 'lesson:<ruleKey>' → 'examples:<ruleKey>'
 */
function AppContent() {
  const posthog = usePostHog();
  const [profileReady, setProfileReady] = useState(false);
  const [betaProfile, setBetaProfile] = useState(null);
  const [coachmarkReady, setCoachmarkReady] = useState(false);
  const [showFeedbackCoachmark, setShowFeedbackCoachmark] = useState(false);
  const [cheatCardIntroSeen, setCheatCardIntroSeen] = useState(false);
  const [showCheatCardIntro, setShowCheatCardIntro] = useState(false);
  const [practiceIntroSeen, setPracticeIntroSeen] = useState(false);
  const [showPracticeIntro, setShowPracticeIntro] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [screen, setScreen] = useState('welcome');
  const [libraryReturnScreen, setLibraryReturnScreen] = useState('home');
  const [openSheet, setOpenSheet] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [vocabSheetOpen, setVocabSheetOpen] = useState(false);
  const { count: vocabCount, intro: vocabIntro } = useVocab();
  const { dismissIntro: dismissVocabIntro } = useVocabActions();
  const chipIntro = useChipIntro();
  const { dismissChipIntro, setChipIntroBlocked } = useChipIntroActions();
  const [collectedSheetKeys, setCollectedSheetKeys] = useState([]);
  const [hiddenRuleKeys, setHiddenRuleKeys] = useState(() => getHiddenRuleKeys());
  const [hiddenChapterKeys, setHiddenChapterKeys] = useState(() =>
    getHiddenChapterKeys()
  );
  const [curriculumVersion, setCurriculumVersion] = useState(0);
  const { progress: lessonProgress, loaded: progressLoaded } = useProgress();
  const [fontsLoaded, fontError] = useFonts({
    [FONTS.arabic]: require('./assets/fonts/UthmanicHafs_V22.ttf'),
    [FONTS.display]: require('./assets/fonts/BarlowCondensed-ExtraBold.ttf'),
    [FONTS.displayMedium]: require('./assets/fonts/BarlowCondensed-SemiBold.ttf'),
  });

  const [fontWaitOver, setFontWaitOver] = useState(false);

  useEffect(() => {
    if (fontError) {
      console.warn('[fonts] failed to load:', fontError?.message || fontError);
    }
  }, [fontError]);

  // Text mounted before a custom font registers keeps the fallback face on
  // Android, so hold the first paint briefly — but never indefinitely.
  useEffect(() => {
    const timer = setTimeout(() => setFontWaitOver(true), FONT_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const fontsSettled = fontsLoaded || Boolean(fontError) || fontWaitOver;

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch((e) => {
      console.warn('[audio] setAudioModeAsync failed:', e?.message || e);
    });
  }, []);

  // The lesson manifest lives on the server so content can change without an
  // app release. Screens render from the bundled snapshot meanwhile, so this
  // only ever needs to trigger a re-render once a newer copy is in place.
  useEffect(() => {
    let cancelled = false;
    initCurriculum().then((changed) => {
      if (!cancelled && changed) setCurriculumVersion((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Restore a saved beta profile (or keep the welcome gate).
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadBetaProfile(),
      loadFeedbackCoachmarkSeen(),
      loadCollectedSheetKeys(),
      loadCheatCardIntroSeen(),
      loadPracticeIntroSeen(),
    ]).then(([profile, coachmarkSeen, collectedKeys, introSeen, practiceSeen]) => {
      if (cancelled) return;
      setCollectedSheetKeys(collectedKeys);
      setCheatCardIntroSeen(introSeen);
      setPracticeIntroSeen(practiceSeen);
      if (profile) {
        setBetaProfile(profile);
        setScreen('home');
        setShowFeedbackCoachmark(!coachmarkSeen);
      }
      setCoachmarkReady(true);
      setProfileReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Tag every event so website vs app is easy to filter in the shared project.
  useEffect(() => {
    if (!posthog) return;
    posthog.register({ product: 'saahibi-app' });
  }, [posthog]);

  // Identify once PostHog is ready and we know who the tester is.
  useEffect(() => {
    if (!posthog || !betaProfile) return;
    identifyBetaUser(posthog, betaProfile);
  }, [posthog, betaProfile]);

  // Manual $screen events — this app doesn't use React Navigation.
  useEffect(() => {
    if (!posthog || !profileReady || !coachmarkReady) return;
    const analyticsScreen =
      showFeedbackCoachmark && screen === 'home'
        ? 'feedback-coachmark'
        : screen;
    const { name, properties } = screenAnalytics(analyticsScreen);
    posthog.screen(name, properties);
  }, [posthog, screen, profileReady, coachmarkReady, showFeedbackCoachmark]);

  useEffect(() => {
    if (!profileReady || !betaProfile) return;
    let cancelled = false;
    refreshContentVisibility().then(({ hiddenRuleKeys: rules, hiddenChapterKeys: chapters }) => {
      if (cancelled) return;
      // Reuse the existing Sets when nothing moved, so navigating between
      // screens doesn't hand every child a new identity.
      setHiddenRuleKeys((current) =>
        sameKeys(current, rules) ? current : new Set(rules)
      );
      setHiddenChapterKeys((current) =>
        sameKeys(current, chapters) ? current : new Set(chapters)
      );
    });
    return () => {
      cancelled = true;
    };
  }, [screen, profileReady, betaProfile]);

  // Cached lesson payloads were filtered with whatever denylist was in force
  // when they were fetched, so an admin change makes them stale. A new
  // curriculum can also repoint a lesson at a different endpoint.
  const visibilitySignature = `${curriculumVersion}|${[...hiddenRuleKeys]
    .sort()
    .join()}|${[...hiddenChapterKeys].sort().join()}`;
  useEffect(() => {
    clearRuleExamplesCache();
  }, [visibilitySignature]);

  const handleWelcomeContinue = useCallback(async ({ name, email }) => {
    try {
      const profile = await saveBetaProfile({ name, email });
      setBetaProfile(profile);
      setScreen('home');
      const coachmarkSeen = await loadFeedbackCoachmarkSeen();
      setShowFeedbackCoachmark(!coachmarkSeen);
    } catch (e) {
      console.warn('[welcome] saveBetaProfile failed:', e?.message || e);
      throw e;
    }
  }, []);

  const dismissFeedbackCoachmark = useCallback(async () => {
    try {
      await saveFeedbackCoachmarkSeen();
    } catch (e) {
      console.warn('[coachmark] save failed:', e?.message || e);
    }
    setShowFeedbackCoachmark(false);
  }, []);

  const submitFeedback = useCallback(
    async (message) => {
      if (!posthog) {
        throw new Error('Analytics unavailable');
      }
      const { name, properties } = screenAnalytics(screen);
      posthog.capture('feedback_submitted', {
        message,
        screen: name,
        ...(properties || {}),
      });
    },
    [posthog, screen]
  );

  const goHome = useCallback(() => setScreen('home'), []);
  const goToChapterOf = useCallback((ruleKey) => {
    const chapter = getChapterForRule(ruleKey);
    setScreen(chapter ? `chapter:${chapter.key}` : 'home');
  }, []);

  const openCheatSheets = useCallback(() => {
    setLibraryReturnScreen((current) => {
      if (screen === 'cheatsheets') return current;
      return screen === 'vocab' || screen === 'practice' ? 'home' : screen;
    });
    setScreen('cheatsheets');
  }, [screen]);

  const closeCheatSheets = useCallback(() => {
    setScreen(libraryReturnScreen || 'home');
  }, [libraryReturnScreen]);

  const openVocab = useCallback(() => setScreen('vocab'), []);
  const openPractice = useCallback(() => {
    setScreen('practice');
    if (!practiceIntroSeen) setShowPracticeIntro(true);
  }, [practiceIntroSeen]);
  const dismissPracticeIntro = useCallback(() => {
    setShowPracticeIntro(false);
    setPracticeIntroSeen(true);
    savePracticeIntroSeen().catch((e) => {
      console.warn('[practice-intro] save failed:', e?.message || e);
    });
  }, []);
  const practiceIntroVisible = showPracticeIntro && screen === 'practice';
  const openLesson = useCallback((ruleKey) => {
    setVocabSheetOpen(false);
    setScreen(`lesson:${ruleKey}`);
  }, []);

  const expandSheet = useCallback((sheet) => {
    if (!sheet) return;
    setOpenSheet(sheet);
  }, []);

  const openPicker = useCallback(() => setPickerOpen(true), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);
  const selectPickerSheet = useCallback((sheet) => {
    setPickerOpen(false);
    if (sheet) setOpenSheet(sheet);
  }, []);

  const openVocabSheet = useCallback(() => setVocabSheetOpen(true), []);
  const closeVocabSheet = useCallback(() => setVocabSheetOpen(false), []);

  // Hand over a lesson's cheat sheet the moment that lesson is completed.
  useEffect(() => {
    if (!progressLoaded || !profileReady) return;
    const unlocked = Object.entries(CHEAT_CARD_UNLOCKS)
      .filter(
        ([ruleKey, sheetKey]) =>
          lessonProgress.lessons?.[ruleKey]?.completedAt &&
          !collectedSheetKeys.includes(sheetKey)
      )
      .map(([ruleKey, sheetKey]) => ({ ruleKey, sheet: getCheatSheetByKey(sheetKey) }))
      .filter(({ sheet }) => sheet);
    if (unlocked.length === 0) return;

    const next = [...collectedSheetKeys, ...unlocked.map(({ sheet }) => sheet.key)];
    setCollectedSheetKeys(next);
    saveCollectedSheetKeys(next).catch((e) => {
      console.warn('[sheets] save failed:', e?.message || e);
    });
    for (const { ruleKey, sheet } of unlocked) {
      posthog?.capture('cheat_card_unlocked', { sheet_key: sheet.key, rule_key: ruleKey });
    }
    setOpenSheet(unlocked[0].sheet);
    if (!cheatCardIntroSeen) setShowCheatCardIntro(true);
  }, [
    progressLoaded,
    profileReady,
    lessonProgress.lessons,
    collectedSheetKeys,
    cheatCardIntroSeen,
    posthog,
  ]);

  const dismissCheatCardIntro = useCallback(() => {
    setShowCheatCardIntro(false);
    setCheatCardIntroSeen(true);
    saveCheatCardIntroSeen().catch((e) => {
      console.warn('[cheat-card-intro] save failed:', e?.message || e);
    });
  }, []);

  const closeSheet = useCallback(() => {
    setOpenSheet(null);
  }, []);

  // The lesson card stays mounted under these, so its chips would otherwise
  // get spotlighted through them.
  const overlayOpen =
    vocabSheetOpen || pickerOpen || feedbackOpen || Boolean(openSheet);
  useEffect(() => {
    setChipIntroBlocked('overlay', overlayOpen);
  }, [overlayOpen, setChipIntroBlocked]);

  const goBack = useCallback(() => {
    if (vocabIntro) {
      dismissVocabIntro();
      return true;
    }
    if (chipIntro) {
      dismissChipIntro();
      return true;
    }
    if (showCheatCardIntro && openSheet) {
      dismissCheatCardIntro();
      return true;
    }
    if (practiceIntroVisible) {
      dismissPracticeIntro();
      return true;
    }
    if (openSheet) {
      closeSheet();
      return true;
    }
    if (vocabSheetOpen) {
      if (!consumeVocabBack()) closeVocabSheet();
      return true;
    }
    if (pickerOpen) {
      closePicker();
      return true;
    }
    if (feedbackOpen) {
      setFeedbackOpen(false);
      return true;
    }
    if (betaProfile && showFeedbackCoachmark && screen === 'home') {
      dismissFeedbackCoachmark();
      return true;
    }
    if (consumeExampleCardBack()) return true;
    if (screen.startsWith('examples:')) {
      goToChapterOf(screen.slice('examples:'.length));
      return true;
    }
    if (screen.startsWith('lesson:')) {
      goToChapterOf(screen.slice('lesson:'.length));
      return true;
    }
    if (screen.startsWith('report:')) {
      goToChapterOf(screen.slice('report:'.length));
      return true;
    }
    if (screen.startsWith('chapter-report:')) {
      setScreen(`chapter:${screen.slice('chapter-report:'.length)}`);
      return true;
    }
    if (screen.startsWith('chapter:')) {
      goHome();
      return true;
    }
    if (screen === 'cheatsheets') {
      closeCheatSheets();
      return true;
    }
    if (screen === 'vocab') {
      if (!consumeVocabBack()) goHome();
      return true;
    }
    if (screen === 'practice') {
      goHome();
      return true;
    }
    return false;
  }, [
    vocabIntro,
    dismissVocabIntro,
    chipIntro,
    dismissChipIntro,
    showCheatCardIntro,
    openSheet,
    dismissCheatCardIntro,
    practiceIntroVisible,
    dismissPracticeIntro,
    closeSheet,
    vocabSheetOpen,
    closeVocabSheet,
    pickerOpen,
    closePicker,
    feedbackOpen,
    betaProfile,
    showFeedbackCoachmark,
    screen,
    dismissFeedbackCoachmark,
    goToChapterOf,
    goHome,
    closeCheatSheets,
  ]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => goBack());
    return () => sub.remove();
  }, [goBack]);

  const edgeBackHandlers = useEdgeBackPanResponder(goBack);

  const locks = buildLocks(lessonProgress.lessons, { hiddenRuleKeys, hiddenChapterKeys });
  const unlockedChapters = Object.keys(locks.chapters)
    .filter((key) => locks.chapters[key].unlocked)
    .join(',');
  const unlockedChaptersRef = useRef(null);

  useEffect(() => {
    if (!progressLoaded) return;
    const current = unlockedChapters ? unlockedChapters.split(',') : [];
    const previous = unlockedChaptersRef.current;
    unlockedChaptersRef.current = current;
    if (!previous) return;
    for (const key of current) {
      if (!previous.includes(key)) posthog?.capture('chapter_unlocked', { chapter_key: key });
    }
  }, [progressLoaded, unlockedChapters, posthog]);

  // Don't block the whole app on the Arabic font — if it fails or hangs on
  // Android, returning null leaves a permanent blank white screen. Welcome /
  // home don't need it; Arabic screens fall back until it loads.
  if (!profileReady || !coachmarkReady || !progressLoaded || !fontsSettled) {
    return (
      <View style={styles.appRoot}>
        <StatusBar style="light" />
      </View>
    );
  }

  const collectedSheets = CHEAT_SHEETS.filter((sheet) =>
    collectedSheetKeys.includes(sheet.key)
  );
  const lessonSheets = collectedSheets.length > 0 ? openPicker : null;

  const homeResume = buildHomeResume({
    progress: lessonProgress,
    locks,
    hiddenRuleKeys,
    hiddenChapterKeys,
    onOpen: (resume) => {
      posthog?.capture('lesson_resumed', {
        rule_key: resume.ruleKey,
        mode: resume.mode,
        card: resume.mode === 'continue' ? resume.index + 1 : null,
        total: resume.total ?? null,
      });
      setScreen(
        resume.mode === 'continue'
          ? `examples:${resume.ruleKey}`
          : `lesson:${resume.ruleKey}`
      );
    },
  });

  let body;

  if (!betaProfile) {
    body = <WelcomeScreen onContinue={handleWelcomeContinue} />;
  } else if (screen.startsWith('chapter:')) {
    const chapterKey = screen.slice('chapter:'.length);
    body = (
      <ChapterScreen
        chapterKey={chapterKey}
        hiddenRuleKeys={hiddenRuleKeys}
        locks={locks}
        onOpenLesson={(ruleKey) => setScreen(`lesson:${ruleKey}`)}
        header={
          <AppHeader
            title="Chapter"
            left={<HeaderButton label="← Home" onPress={goHome} />}
          />
        }
      />
    );
  } else if (screen.startsWith('lesson:')) {
    const ruleKey = screen.slice('lesson:'.length);
    const rule = getRuleByKey(ruleKey);
    const onBack = () => goToChapterOf(ruleKey);

    if (!rule) {
      body = (
        <UnknownRuleScreen
          ruleKey={ruleKey}
          onBack={goHome}
        />
      );
    } else if (!isLessonUnlocked(locks, ruleKey)) {
      body = <LockedRuleScreen rule={rule} onBack={onBack} />;
    } else {
      body = (
        <LessonIntroScreen
          rule={rule}
          onStartLesson={() => setScreen(`examples:${ruleKey}`)}
          header={
            <AppHeader
              title="Lesson"
              left={<HeaderButton label="← Back" onPress={onBack} />}
            />
          }
        />
      );
    }
  } else if (screen.startsWith('examples:')) {
    const ruleKey = screen.slice('examples:'.length);
    const rule = getRuleByKey(ruleKey);
    const onBack = () => goToChapterOf(ruleKey);

    if (!rule) {
      body = (
        <UnknownRuleScreen
          ruleKey={ruleKey}
          onBack={goHome}
        />
      );
    } else if (!isLessonUnlocked(locks, ruleKey)) {
      body = <LockedRuleScreen rule={rule} onBack={onBack} />;
    } else if (rule.status !== 'available') {
      body = (
        <PendingRuleScreen
          rule={rule}
          onBack={onBack}
        />
      );
    } else {
      const nextKey = getNextLessonKey(
        ruleKey,
        hiddenRuleKeys,
        hiddenChapterKeys
      );
      const onNextLesson = () => setScreen(`report:${ruleKey}`);
      const nextRule = nextKey ? getRuleByKey(nextKey) : null;
      const lessonVocab = isVocabUnlocked(getChapterForRule(ruleKey)?.key)
        ? openVocabSheet
        : null;
      const nextEndpoint =
        nextRule?.status === 'available' ? nextRule.endpoint : null;
      const header = (
        <AppHeader
          title={rule.simpleTitle ?? rule.title}
          left={<HeaderButton label="← Back" onPress={onBack} />}
        />
      );
      // Keyed by rule so moving between lessons starts a screen from scratch
      // instead of reusing the previous lesson's scroll and reveal position.
      body =
        rule.screenType === 'mawsuf-sifah' ? (
          <MawsufSifahScreen
            key={ruleKey}
            rule={rule}
            header={header}
            onNextLesson={onNextLesson}
            nextEndpoint={nextEndpoint}
            onCheatSheets={lessonSheets}
            onVocab={lessonVocab}
          />
        ) : (
          <RuleExamplesScreen
            key={ruleKey}
            rule={rule}
            header={header}
            onNextLesson={onNextLesson}
            nextEndpoint={nextEndpoint}
            onCheatSheets={lessonSheets}
            onVocab={lessonVocab}
          />
        );
    }
  } else if (screen.startsWith('report:')) {
    const ruleKey = screen.slice('report:'.length);
    const step = nextStep(ruleKey, hiddenRuleKeys, hiddenChapterKeys);
    const backToChapter = () => goToChapterOf(ruleKey);
    body = getRuleByKey(ruleKey) ? (
      <LessonReportScreen
        key={ruleKey}
        ruleKey={ruleKey}
        step={step}
        nextUnlocked={Boolean(step.nextKey) && isLessonUnlocked(locks, step.nextKey)}
        onStartNext={() => setScreen(`lesson:${step.nextKey}`)}
        onChapterSummary={() =>
          step.chapter ? setScreen(`chapter-report:${step.chapter.key}`) : goHome()
        }
        onBackToChapter={backToChapter}
        header={
          <AppHeader
            title="Lesson report"
            left={<HeaderButton label="← Chapter" onPress={backToChapter} />}
          />
        }
      />
    ) : (
      <UnknownRuleScreen ruleKey={ruleKey} onBack={goHome} />
    );
  } else if (screen.startsWith('chapter-report:')) {
    const chapterKey = screen.slice('chapter-report:'.length);
    const nextChapter = nextChapterAfter(chapterKey, hiddenRuleKeys, hiddenChapterKeys);
    const backToChapter = () => setScreen(`chapter:${chapterKey}`);
    body = (
      <ChapterReportScreen
        key={chapterKey}
        chapterKey={chapterKey}
        hiddenRuleKeys={hiddenRuleKeys}
        nextChapter={nextChapter}
        onStartNextChapter={() =>
          setScreen(
            nextChapter.firstKey && isLessonUnlocked(locks, nextChapter.firstKey)
              ? `lesson:${nextChapter.firstKey}`
              : `chapter:${nextChapter.key}`
          )
        }
        onBackToChapter={backToChapter}
        onHome={goHome}
        header={
          <AppHeader
            title="Chapter report"
            left={<HeaderButton label="← Chapter" onPress={backToChapter} />}
          />
        }
      />
    );
  } else if (screen === 'cheatsheets') {
    const fromHub = libraryReturnScreen === 'home';
    body = (
      <CheatSheetsScreen
        sheets={collectedSheets}
        onBack={fromHub ? null : closeCheatSheets}
        onOpenSheet={expandSheet}
      />
    );
  } else if (screen === 'vocab') {
    body = <VocabScreen onOpenLesson={openLesson} />;
  } else if (screen === 'practice') {
    body = <PracticeScreen onOpenLesson={openLesson} />;
  } else {
    body = (
      <HomeScreen
        resume={homeResume}
        onNavigate={setScreen}
        hiddenRuleKeys={hiddenRuleKeys}
        hiddenChapterKeys={hiddenChapterKeys}
        locks={locks}
      />
    );
  }

  const coachmarkVisible =
    Boolean(betaProfile) && showFeedbackCoachmark && screen === 'home';

  const isHub =
    screen === 'home' ||
    screen === 'cheatsheets' ||
    screen === 'vocab' ||
    screen === 'practice';
  const practiceUnlocked = Object.values(lessonProgress.lessons).some(
    (entry) => entry?.completedAt
  );

  return (
    <View style={styles.appRoot} {...(edgeBackHandlers ?? {})}>
      <StatusBar style="light" />
      <View style={styles.bodySlot}>{body}</View>
      {betaProfile && isHub ? (
        <HubTabBar
          active={
            screen === 'cheatsheets' || screen === 'vocab' || screen === 'practice'
              ? screen
              : 'home'
          }
          onChapters={goHome}
          onCheatSheets={openCheatSheets}
          onVocab={openVocab}
          onPractice={openPractice}
          showSheets={collectedSheetKeys.length > 0}
          showVocab={vocabCount > 0}
          showPractice={practiceUnlocked}
        />
      ) : null}
      {betaProfile && !coachmarkVisible ? (
        <Tap
          onPress={() => setFeedbackOpen(true)}
          style={styles.feedbackFab}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Send feedback"
        >
          <Text style={styles.feedbackFabText}>Feedback</Text>
        </Tap>
      ) : null}
      {betaProfile ? (
        <FeedbackModal
          visible={feedbackOpen}
          onClose={() => setFeedbackOpen(false)}
          onSubmit={submitFeedback}
        />
      ) : null}
      {coachmarkVisible ? (
        <FeedbackCoachmark onDismiss={dismissFeedbackCoachmark} />
      ) : null}
      <CheatSheetPicker
        visible={pickerOpen}
        sheets={collectedSheets}
        onSelect={selectPickerSheet}
        onClose={closePicker}
      />
      <VocabSheet
        visible={vocabSheetOpen}
        onClose={closeVocabSheet}
        onOpenLesson={openLesson}
      />
      <VocabFlyLayer />
      {practiceIntroVisible ? <PracticeIntro onDismiss={dismissPracticeIntro} /> : null}
      <VocabIntro onOpenVocab={openVocabSheet} />
      <GrammarChipIntro />
      <CheatSheetViewer
        sheet={openSheet}
        visible={Boolean(openSheet)}
        onClose={showCheatCardIntro ? dismissCheatCardIntro : closeSheet}
      >
        {showCheatCardIntro && openSheet ? (
          <CheatCardIntro sheet={openSheet} onDismiss={dismissCheatCardIntro} />
        ) : null}
      </CheatSheetViewer>
    </View>
  );
}

export default function App() {
  return (
    <PostHogProvider
      apiKey={POSTHOG_API_KEY}
      options={posthogOptions}
      autocapture={{
        // No React Navigation — screens are tracked manually in AppContent.
        captureScreens: false,
        captureTouches: false,
      }}
    >
      <ProgressProvider>
        <VocabProvider>
          <GrammarChipIntroProvider>
            <AppContent />
          </GrammarChipIntroProvider>
        </VocabProvider>
      </ProgressProvider>
    </PostHogProvider>
  );
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  bodySlot: {
    flex: 1,
  },
  feedbackFab: {
    position: 'absolute',
    right: 16,
    top: Platform.OS === 'ios' ? 56 : 40,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.glassStrong,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    zIndex: 20,
  },
  feedbackFabText: {
    ...TEXT.kicker,
    color: COLORS.textPrimary,
    fontSize: 15,
  },
  screenBody: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingTop: 52,
    paddingBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  headerSide: {
    flexGrow: 1,
    flexShrink: 0,
    flexBasis: 0,
    minHeight: 36,
    justifyContent: 'center',
  },
  headerSideRight: {
    alignItems: 'flex-end',
  },
  headerTitleWrap: {
    flexShrink: 1,
    maxWidth: '52%',
    paddingHorizontal: 8,
  },
  headerTitle: {
    ...TEXT.kicker,
    color: COLORS.textPrimary,
    fontSize: 18,
    letterSpacing: 0.8,
    textAlign: 'center',
  },
  headerButton: {
    alignSelf: 'flex-start',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  headerButtonText: {
    ...TEXT.kicker,
    color: COLORS.textPrimary,
    fontSize: 14,
    letterSpacing: 0.6,
  },

  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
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
