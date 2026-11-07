/**
 * Links a Quran word to the root-meaning form it is spelled as.
 *
 * Candidates are found by bare letters, then ranked by their vowels so that
 * forms sharing letters (شَكُور / شُكُور, أَنْزَلَ / أُنْزِلَ) are told apart.
 * Kept free of React Native imports so Node scripts can audit it.
 */

const LETTER_ALIASES = {
  'أ': 'ا',
  'إ': 'ا',
  'آ': 'ا',
  'ٱ': 'ا',
  'ء': 'ا',
  'ؤ': 'و',
  'ئ': 'ي',
  'ى': 'ي',
  'ة': 'ت',
};

const VOWELS = {
  '\u064E': 'a',
  '\u064B': 'an',
  '\u064F': 'u',
  '\u064C': 'un',
  '\u0650': 'i',
  '\u064D': 'in',
  '\u0652': null,
  '\u06E1': null,
};
const SHADDA = '\u0651';
const TA_MARBUTA = '\u0629';
const IGNORED_MARKS = /[\u0610-\u061A\u0653-\u065F\u0670\u06D6-\u06ED\u0640]/;
const HAMZA_SEATS = new Set(['أ', 'إ', 'آ']);

export function normalizeLetter(char) {
  return LETTER_ALIASES[char] ?? char;
}

/**
 * Letters with the marks on each: `{ raw, letter, vowel, shadda, marked }`.
 * A leading ال is dropped (with the sun-letter shadda it causes), since
 * root-meaning forms list some nouns with the article.
 */
function parseLetters(text) {
  const letters = [];
  for (const char of String(text ?? '').replace(/\s/g, '')) {
    const last = letters[letters.length - 1];
    if (char === SHADDA) {
      if (last) {
        last.shadda = true;
        last.marked = true;
      }
      continue;
    }
    if (char in VOWELS) {
      if (last) {
        last.vowel = VOWELS[char];
        last.marked = true;
      }
      continue;
    }
    if (IGNORED_MARKS.test(char)) continue;
    letters.push({
      raw: char,
      letter: normalizeLetter(char),
      vowel: null,
      shadda: false,
      marked: false,
    });
  }
  if (letters.length > 3 && letters[0].letter === 'ا' && letters[1].letter === 'ل') {
    letters.splice(0, 2);
    letters[0].shadda = false;
    letters[0].marked = letters[0].vowel !== null;
  }
  return letters;
}

/** Bare, comparable spelling: no marks, hamza and alif forms folded, no leading ال. */
export function bareKey(text) {
  return parseLetters(text)
    .map((l) => l.letter)
    .join('');
}

/**
 * Vowel disagreements between two spellings with the same bare letters.
 * Unmarked letters match anything (many forms are unvowelled). The last
 * letter's vowel is the case ending, and a leading alif's vowel is wasl.
 */
function vowelConflicts(a, b) {
  let conflicts = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.raw !== y.raw && HAMZA_SEATS.has(x.raw) && HAMZA_SEATS.has(y.raw)) {
      conflicts++;
    }
    if (i === a.length - 1 || (i === 0 && x.letter === 'ا')) continue;
    if (!x.marked || !y.marked) continue;
    if (x.vowel?.[0] !== y.vowel?.[0]) conflicts++;
    if (x.shadda !== y.shadda) conflicts++;
  }
  return conflicts;
}

/**
 * Verb glosses read "to …" (or "1 to …" when senses are numbered); without
 * glosses, a final plain fatha (past tense) is the hint. Spellings like
 * أَوْفَى are both a verb and an elative.
 */
function looksLikeVerb(form, letters) {
  const gloss = form.meanings?.find(Boolean);
  if (gloss) return /^(\d+\s*)?to\s/i.test(gloss.trim());
  return letters[letters.length - 1]?.vowel === 'a';
}

function isMark(char) {
  return char === SHADDA || char in VOWELS || IGNORED_MARKS.test(char);
}

/**
 * The lemma with a final ة removed, vowels on the stem kept. Null unless the
 * last letter really is ta marbuta, so a verb ending in plain ت is left alone.
 */
function stemWithoutTaMarbuta(text) {
  const chars = [...String(text ?? '').replace(/\s/g, '')];
  let lastBase = -1;
  for (let i = 0; i < chars.length; i++) {
    if (isMark(chars[i])) continue;
    lastBase = i;
  }
  if (lastBase < 0 || chars[lastBase] !== TA_MARBUTA) return null;
  return chars.slice(0, lastBase).join('');
}

function bestOf(spelling, candidates, partOfSpeech) {
  if (candidates.length === 1) return candidates[0];
  const target = parseLetters(spelling);
  const isVerb = partOfSpeech === 'V';
  let best = null;
  for (const form of candidates) {
    const letters = parseLetters(form.arabic);
    const score = {
      form,
      conflicts: vowelConflicts(target, letters),
      posMismatch: looksLikeVerb(form, letters) === isVerb ? 0 : 1,
      count: Number(form.count) || 0,
    };
    if (
      !best ||
      score.conflicts < best.conflicts ||
      (score.conflicts === best.conflicts &&
        (score.posMismatch < best.posMismatch ||
          (score.posMismatch === best.posMismatch && score.count > best.count)))
    ) {
      best = score;
    }
  }
  return best.form;
}

/**
 * The root-meaning form a word is spelled as, or null. `word` is
 * `{ text, grammar: { lemma, partOfSpeech, phrase } }`. A server-detected
 * phrase (`اِثْنَتَا عَشْرَةَ`) is used as-is when present. Otherwise the
 * surface text is tried, then the lemma. A feminine lemma (ثَمَرَة) that
 * still matches nothing is tried once more with its final ة dropped, so it
 * can meet the masculine or collective form (ثَمَرٌ).
 */
export function matchForm(word, rootData) {
  const forms = Array.isArray(rootData?.forms) ? rootData.forms : [];
  if (forms.length === 0) return null;
  const phraseArabic = word?.grammar?.phrase?.arabic;
  if (phraseArabic) {
    const hit = forms.find((form) => form?.arabic === phraseArabic);
    if (hit) return hit;
  }
  const partOfSpeech = word?.grammar?.partOfSpeech ?? null;
  for (const spelling of [word?.text, word?.grammar?.lemma]) {
    if (!spelling) continue;
    const key = bareKey(spelling);
    if (!key) continue;
    const candidates = forms.filter((form) => form?.arabic && bareKey(form.arabic) === key);
    if (candidates.length > 0) return bestOf(spelling, candidates, partOfSpeech);
  }

  const stem = stemWithoutTaMarbuta(word?.grammar?.lemma);
  if (!stem) return null;
  const strippedKey = bareKey(stem);
  if (!strippedKey) return null;
  const candidates = forms.filter((form) => form?.arabic && bareKey(form.arabic) === strippedKey);
  if (candidates.length === 0) return null;
  return bestOf(stem, candidates, partOfSpeech);
}

/**
 * Identity of a form within its root, used to mark rows. Some roots list one
 * spelling as separate words (أَوْفَى "to fulfil" / "fuller"), so the
 * transliteration and Quran count are part of it.
 */
export function formId(form) {
  if (!form?.arabic) return null;
  const gloss = form.meanings?.[0] ?? '';
  return `${form.arabic}|${form.transliteration ?? ''}|${form.count ?? ''}|${gloss}`;
}
