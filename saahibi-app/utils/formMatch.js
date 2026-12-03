/**
 * Links a Quran word to the root-meaning form it is spelled as.
 *
 * The Quran's Uthmani script and the dictionary spell the same word
 * differently (بَيِّنَٰت / بَيِّنَات, قُرْءَان / قُرْآن), the Quran word carries
 * its clitics (وَلِلْمُتَّقِينَ), and the dictionary lists a sound plural under
 * one case only (مُتَّقُون for مُتَّقِينَ). So each spelling is read several
 * ways, each with a cost, and the cheapest reading that names a form wins.
 * Candidates sharing letters are then ranked by their vowels so that forms
 * like شَكُور / شُكُور and أَنْزَلَ / أُنْزِلَ are told apart.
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
const SUKUN = '\u0652';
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

const VERB_GLOSS = /^(?:(?:\d+|[a-z]|[ivx]+|either:|made|caused)\s+)*to\s/i;

/**
 * Verb glosses open with "to …", perhaps behind sense markers ("u I to
 * tell…", "either: to make…", "made to absorb"). Without glosses the
 * spelling is the hint: a person prefix makes an imperfect (يُقْبَلُ,
 * يَعْقِلُونَ); otherwise a plural ending (مُسْلِمُونَ) makes a noun and a
 * final plain fatha a past tense. Spellings like أَوْفَى are both a verb
 * and an elative.
 */
function looksLikeVerb(form, letters) {
  const gloss = form.meanings?.find(Boolean);
  if (gloss) return VERB_GLOSS.test(gloss.trim());
  const last = letters[letters.length - 1]?.vowel;
  const imperfect = IMPERFECT_TO.includes(letters[0]?.letter);
  if (/(ون|ين)$/.test(keyOf(letters))) return imperfect;
  return last === 'a' || (last === 'u' && imperfect);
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

// ---------------------------------------------------------------------------
// Readings: one spelling turned into letter sequences a form could have.

const MATCH_ALIASES = {
  'أ': 'ء',
  'إ': 'ء',
  'ؤ': 'ء',
  'ئ': 'ء',
  'ٱ': 'ا',
  'ى': 'ي',
  'ة': 'ت',
};
const HAMZA_MARKS = new Set(['\u0654', '\u0655']);
const HAMZA_CARRIERS = new Set(['ا', 'و', 'ي', 'ى']);
const SMALL_LETTERS = { '\u0670': 'ا', '\u06E5': 'و', '\u06E6': 'ي' };
const SILENT_MARK = '\u06DF';

/**
 * Letters for matching. Unlike `parseLetters`, every hamza is one letter
 * whatever its seat (رَءُوف = رَؤُوف, آ = ءا), and the Uthmani small alif,
 * waw and ya (ٰ ۥ ۦ) and letters marked silent (ا۟) are kept but flagged
 * `optional`, since the dictionary writes some of them and not others.
 */
function matchLetters(text) {
  const letters = [];
  const push = (raw, letter, optional = null) =>
    letters.push({ raw, letter, vowel: null, shadda: false, marked: false, optional });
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
    if (HAMZA_MARKS.has(char)) {
      if (last && !last.optional && HAMZA_CARRIERS.has(last.raw)) last.letter = 'ء';
      else push(char, 'ء');
      continue;
    }
    if (char in SMALL_LETTERS) {
      if (char === '\u0670' && last?.raw === 'ى') continue; // ىٰ is one long ā already
      if (char === '\u0670' && last?.raw === 'و' && !last.marked) {
        last.letter = 'ا'; // صَلَوٰة, زَكَوٰة, حَيَوٰة: the waw is spelling for ā
        continue;
      }
      if (char !== '\u0670' && last?.letter === 'ه') continue; // the pronoun's long vowel: ـهُۥ, ـهِۦ
      push(char, SMALL_LETTERS[char], 'small');
      continue;
    }
    if (char === SILENT_MARK) {
      if (last) last.optional = 'silent';
      continue;
    }
    if (char === 'آ') {
      push('ء', 'ء');
      push('ا', 'ا');
      continue;
    }
    if (IGNORED_MARKS.test(char)) continue;
    push(char, MATCH_ALIASES[char] ?? char);
  }

  // The alif after tanween fath (ـًا) is usually spelling only (رِبًا / رِبَا).
  const end = letters[letters.length - 1];
  const beforeEnd = letters[letters.length - 2];
  if (end?.letter === 'ا' && !end.optional && beforeEnd) {
    if (end.vowel === 'an') {
      beforeEnd.vowel = 'an';
      end.vowel = null;
    }
    if (beforeEnd.vowel === 'an') end.optional = 'silent';
  }

  if (letters.length > 3 && letters[0].letter === 'ا' && letters[1].letter === 'ل') {
    // ٱلَّيْل: the Quran writes the article's lam and a noun's own lam as one لّ.
    const merged = letters[1].shadda && letters[0].raw === 'ٱ';
    letters.splice(0, merged ? 1 : 2);
    letters[0].shadda = false;
    letters[0].marked = letters[0].vowel !== null;
  }
  return letters;
}

/** Small letters as written, or left out; silent letters left out, or as written. */
const OPTIONAL_READINGS = [
  { small: true, silent: false, cost: 0 },
  { small: false, silent: false, cost: 0.5 },
  { small: true, silent: true, cost: 0.6 },
];

function realize(letters, { small, silent }) {
  return letters.filter(
    (l) => !l.optional || (l.optional === 'small' ? small : silent)
  );
}

const keyOf = (letters) => letters.map((l) => l.letter).join('');

function startsWith(letters, text, at = 0) {
  if (letters.length - at < text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (letters[at + i].letter !== text[i]) return false;
  }
  return true;
}

function endsWith(letters, text) {
  return startsWith(letters, text, letters.length - text.length);
}

const plain = (letter) => ({
  raw: letter,
  letter,
  vowel: null,
  shadda: false,
  marked: false,
  optional: null,
});

const CLITIC_COST = 0.5;
const SUFFIX_COST = 0.75;
const ENDING_COST = 0.75;

/**
 * Clitics a Quran word can open with: a conjunction (وَ فَ), then a
 * preposition or particle (بِ لِ كَ سَ), then the article (ال, or just ل
 * after لِ as in لِلْمُتَّقِينَ). A verb takes only وَ فَ, then لِ or سَ.
 */
function prefixReadings(letters, verb) {
  const out = [];
  const particles = verb ? ['', 'ل', 'س'] : ['', 'ب', 'ل', 'ك', 'س'];
  for (const conj of ['', 'و', 'ف']) {
    if (conj && !startsWith(letters, conj)) continue;
    for (const particle of particles) {
      if (particle && !startsWith(letters, particle, conj.length)) continue;
      const articles = verb ? [''] : particle === 'ل' ? ['', 'ال', 'ل'] : ['', 'ال'];
      for (const article of articles) {
        const at = conj.length + particle.length;
        if (article && !startsWith(letters, article, at)) continue;
        const mergedLam = article === 'ال' && letters[at + 1].shadda;
        const cut = at + article.length - (mergedLam ? 1 : 0);
        if (cut === 0 || letters.length - cut < 2) continue;
        const rest = letters.slice(cut);
        if (article) rest[0] = { ...rest[0], shadda: false };
        const parts = Boolean(conj) + Boolean(particle) + Boolean(article);
        out.push({ letters: rest, cost: parts * CLITIC_COST });
      }
    }
  }
  return out;
}

const PRONOUN_SUFFIXES = ['هما', 'كما', 'هم', 'هن', 'كم', 'كن', 'ها', 'نا', 'ني', 'ه', 'ك', 'ي'];

function suffixReadings(letters) {
  const out = [];
  for (const suffix of PRONOUN_SUFFIXES) {
    if (letters.length - suffix.length < 2 || !endsWith(letters, suffix)) continue;
    out.push({ letters: letters.slice(0, -suffix.length), cost: SUFFIX_COST });
  }
  return out;
}

/**
 * The same sound plural or dual in another case: ـِينَ / ـُونَ / ـَانِ, and
 * the short ـِي / ـُو / ـَا they become before a possessive (مُجْرِمِيهَا).
 * The vowel before the ending changes with the case, so it is dropped.
 */
const ENDING_SWAPS = [
  ['ين', ['ون', 'ان']],
  ['ون', ['ين']],
  ['ان', ['ين']],
  ['ي', ['ين', 'ون', 'ان']],
  ['و', ['ون', 'ين']],
  ['ا', ['ان']],
];

/**
 * A final ـِي is usually "my" (عَيْنِي), so when the word's number is unknown
 * reading it as a shortened plural (مُجْرِمِي) costs more than stripping it.
 */
function endingReadings(letters, plural) {
  const out = [];
  const last = letters[letters.length - 1];
  for (const [from, tos] of ENDING_SWAPS) {
    if (letters.length - from.length < 2 || !endsWith(letters, from)) continue;
    if (from === 'ي' && last.vowel === 'a' && !last.shadda) continue; // يَدِيَ
    const stem = letters.slice(0, -from.length);
    stem[stem.length - 1] = { ...stem[stem.length - 1], vowel: null, marked: false };
    const cost = from === 'ي' && !plural ? SUFFIX_COST + 0.25 : ENDING_COST;
    for (const to of tos) {
      out.push({ letters: [...stem, ...[...to].map(plain)], cost });
    }
  }
  return out;
}

/**
 * Person prefixes an imperfect verb may be swapped between. أ is only ever
 * swapped away from: read as أ, a يُفْعِلُ would meet the passive past
 * (يُرِيدُ / أُرِيدَ) or measure IV (يَسْمَعُ / أَسْمَعَ).
 */
const IMPERFECT_FROM = ['ي', 'ت', 'ن', 'ء'];
const IMPERFECT_TO = ['ي', 'ت', 'ن'];

/**
 * Starts a spelling can be read with: as written; a hamzated alif as a
 * plain one and back (the corpus lemma اسْتَطاعَ, the dictionary
 * إِسْتَطَاعَ), though never the Quran's wasla (ٱسْمَعْ is not أَسْمَعَ);
 * and for a verb, the imperfect in another person (the dictionary lists
 * تَرْجُو for يَرْجُو).
 */
function startReadings(letters, verb) {
  const out = [{ letters, cost: 0 }];
  const first = letters[0];
  const swapFirst = (letter, cost) =>
    out.push({ letters: [{ ...first, letter, raw: letter }, ...letters.slice(1)], cost });
  if (first.letter === 'ء' && (first.raw === 'أ' || first.raw === 'إ')) swapFirst('ا', 0.25);
  if (first.raw === 'ا') swapFirst('ء', 0.25);
  if (verb && letters.length >= 3 && IMPERFECT_FROM.includes(first.letter)) {
    for (const prefix of IMPERFECT_TO) {
      if (prefix !== first.letter) swapFirst(prefix, 0.5);
    }
  }
  return out;
}

const WEAK_ENDINGS = { 'ا': ['ي'], 'ي': ['ا'], 'و': ['ي', 'ا'] };

/**
 * The corpus spells some verb lemmas unlike any dictionary headword: with
 * the doubled letter split (أَحْبَبْ for أَحَبَّ), a weak final letter
 * swapped or dropped (عَصا, مَشَ for عَصَى, مَشَى), the middle alif
 * dropped (عُذْ for عَاذَ), or a feminine ـَتْ kept (مَلَكَتْ for مَلَكَ).
 */
function verbLemmaReadings(letters) {
  const out = [];
  const n = letters.length;
  const last = letters[n - 1];
  const push = (list, cost) => out.push({ letters: list, cost });
  if (n >= 3 && last.letter === 'ت' && last.vowel === null) push(letters.slice(0, -1), 0.25);
  if (n >= 3 && last.letter === letters[n - 2].letter) {
    push([...letters.slice(0, -2), { ...letters[n - 2], shadda: true, vowel: null }], 0.25);
  }
  for (const to of WEAK_ENDINGS[last.letter] ?? []) {
    push([...letters.slice(0, -1), { ...last, letter: to, raw: to }], 0.25);
  }
  if (n === 2) {
    for (const to of ['ي', 'ا']) push([...letters, plain(to)], 0.5);
    push([letters[0], plain('ا'), letters[1]], 0.5);
  }
  return out;
}

/** A defective noun drops its final ي under tanween or in the corpus lemma: هَادٍ, وَاد. */
function defectiveNounReadings(letters) {
  const n = letters.length;
  const last = letters[n - 1];
  if (last.letter === 'ي') return [];
  const tanween = last.vowel === 'in';
  const faalShape = n === 3 && letters[1].letter === 'ا';
  return tanween || faalShape ? [{ letters: [...letters, plain('ي')], cost: 0.5 }] : [];
}

/**
 * Every reading of a spelling with its cost. `clitics` allows stripping
 * prefixes and suffixes (surface text only; a lemma is already bare). A
 * noun may also swap a plural or dual ending for another case, unless its
 * `number` says it is singular (0 or 1; 2 is dual, 3 plural).
 */
function readingsOf(spelling, { clitics, verb, number }) {
  const known = number != null && number !== '';
  const plural = known && Number(number) >= 2;
  const swaps = clitics && !verb && (!known || plural);
  const parsed = matchLetters(spelling);
  if (parsed.length === 0) return [];
  const out = [];
  const add = (letters, cost) => out.push({ letters, cost });
  for (const option of OPTIONAL_READINGS) {
    const realized = realize(parsed, option);
    if (realized.length === 0) continue;
    const stems = [{ letters: realized, cost: 0 }];
    if (clitics) stems.push(...prefixReadings(realized, verb));
    for (const stem of stems) {
      const bares = [{ letters: stem.letters, cost: 0 }];
      if (clitics) bares.push(...suffixReadings(stem.letters));
      for (const bare of bares) {
        const shapes = [{ letters: bare.letters, cost: 0 }];
        if (verb && !clitics) shapes.push(...verbLemmaReadings(bare.letters));
        if (!verb) shapes.push(...defectiveNounReadings(bare.letters));
        for (const shape of shapes) {
          for (const start of startReadings(shape.letters, verb)) {
            const cost = option.cost + stem.cost + bare.cost + shape.cost + start.cost;
            add(start.letters, cost);
            if (!swaps) continue;
            for (const swap of endingReadings(start.letters, plural)) {
              add(swap.letters, cost + swap.cost);
            }
          }
        }
      }
    }
  }
  return out;
}

/** Forms of a root by every key they can be read as. Cached per payload. */
const formIndexCache = new WeakMap();

function formIndex(rootData) {
  const cached = formIndexCache.get(rootData);
  if (cached) return cached;
  const index = new Map();
  for (const form of rootData.forms) {
    if (!form?.arabic) continue;
    const parsed = matchLetters(form.arabic);
    const seen = new Set();
    for (const option of OPTIONAL_READINGS) {
      const letters = realize(parsed, option);
      const key = keyOf(letters);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!index.has(key)) index.set(key, []);
      index.get(key).push({ form, letters });
    }
  }
  formIndexCache.set(rootData, index);
  return index;
}

/** The letters a word's stem segment is written with, when the API sent segments. */
function stemText(grammar) {
  const segments = Array.isArray(grammar?.segments) ? grammar.segments : [];
  return segments.find((s) => s?.root)?.text ?? null;
}

/**
 * Added to a reading's cost per vowel that disagrees with the form, and when
 * a verb lands on a noun (or a noun on a verb). A verb's vowels tell its
 * voice and measure apart (يَعْلَمُ / يُعْلَمُ), so they weigh more there.
 */
const CONFLICT_COST = { verb: 2, noun: 1.25 };
const POS_MISMATCH_COST = 2;

/**
 * A form ending in sukun is a particle or an imperative, not a noun (نَعَمْ
 * "yes" beside نَعَمٌ "cattle"), unless it is a dual before a possessive
 * (اِبْنَيْ).
 */
function endsLikeParticle(form) {
  return form.arabic.endsWith(SUKUN) && !form.arabic.endsWith(`ي${SUKUN}`);
}

function posMismatch(form, letters, isVerb) {
  const verbLike = looksLikeVerb(form, letters);
  if (isVerb) return verbLike ? 0 : 1;
  return verbLike || endsLikeParticle(form) ? 1 : 0;
}

/** The best of several forms sharing a reading's letters. */
function bestOf(target, candidates, isVerb) {
  let best = null;
  for (const { form, letters } of candidates) {
    const score = {
      form,
      conflicts: vowelConflicts(target, letters),
      posMismatch: posMismatch(form, letters, isVerb),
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
  return best;
}

/**
 * The form whose reading costs least once its vowel and part-of-speech
 * disagreements are added. `spellings` are `{ text, clitics, cost, lemma }`.
 * A lemma names its own entry, so its part of speech is not second-guessed
 * from the gloss (the dictionary glosses the verb آمَنَ "those who believe
 * in God").
 */
function cheapestMatch(spellings, index, { isVerb, number }) {
  const readings = [];
  for (const { text, clitics, cost, lemma } of spellings) {
    if (!text) continue;
    for (const reading of readingsOf(text, { clitics, verb: isVerb, number })) {
      readings.push({ letters: reading.letters, cost: reading.cost + cost, trusted: Boolean(lemma) });
    }
  }
  readings.sort((a, b) => a.cost - b.cost);

  const conflictCost = isVerb ? CONFLICT_COST.verb : CONFLICT_COST.noun;
  let best = null;
  for (const reading of readings) {
    if (best && reading.cost >= best.score) break;
    const found = index.get(keyOf(reading.letters));
    if (!found?.length) continue;
    const pick = bestOf(reading.letters, found, isVerb);
    const posCost = reading.trusted ? 0 : pick.posMismatch * POS_MISMATCH_COST;
    const score = reading.cost + pick.conflicts * conflictCost + posCost;
    if (!best || score < best.score) best = { form: pick.form, score };
  }
  return best?.form ?? null;
}

/**
 * The root-meaning form a word is spelled as, or null. `word` is
 * `{ text, grammar: { lemma, partOfSpeech, phrase, segments } }`. A
 * server-detected phrase (`اِثْنَتَا عَشْرَةَ`) is used as-is when present.
 * Otherwise the word as written in the verse is read (whole, so يَوْمَئِذٍ
 * stays one word; with clitics peeled off; and as its stem segment, when
 * the API sent segments), so a plural keeps its
 * plural form. A noun's lemma, which is always singular, is the fallback;
 * a verb's lemma (its past tense) is preferred over a conjugation that
 * only happens to share letters with another form. A feminine lemma
 * (ثَمَرَة) is also tried with its final ة dropped, so it can meet the
 * masculine or collective form (ثَمَرٌ).
 */
export function matchForm(word, rootData) {
  const forms = Array.isArray(rootData?.forms) ? rootData.forms : [];
  if (forms.length === 0) return null;
  const phraseArabic = word?.grammar?.phrase?.arabic;
  if (phraseArabic) {
    const hit = forms.find((form) => form?.arabic === phraseArabic);
    if (hit) return hit;
  }
  const grammar = word?.grammar;
  const isVerb = grammar?.partOfSpeech === 'V';
  return cheapestMatch(
    [
      { text: word?.text, clitics: true, cost: 0 },
      { text: stemText(grammar), clitics: true, cost: 0 },
      { text: grammar?.lemma, clitics: false, cost: isVerb ? 1.5 : 3, lemma: true },
      { text: stemWithoutTaMarbuta(grammar?.lemma), clitics: false, cost: 4, lemma: true },
    ],
    formIndex(rootData),
    { isVerb, number: grammar?.number }
  );
}

// ---------------------------------------------------------------------------
// Meanings for forms the dictionary left without one.

/** Keys a plural or dual could have as its singular: مُجْرِمُون → مجرم, بَيِّنَات → بينت. */
function singularKeys(letters) {
  const key = keyOf(letters);
  const keys = [];
  const cut = (n, ...ends) => {
    if (key.length - n < 2) return;
    for (const end of ends) keys.push(key.slice(0, -n) + end);
  };
  if (/ت(ان|ين)$/.test(key)) cut(3, 'ت', '');
  if (/(ون|ين|ان)$/.test(key)) cut(2, '');
  if (/ات$/.test(key)) cut(2, 'ت', '');
  if (letters[letters.length - 1]?.raw === TA_MARBUTA) cut(1, '');
  return keys;
}

/** How well two spellings' vowels agree over the letters they share. */
function vowelAgreement(a, b) {
  let score = 0;
  for (let i = 0; i < Math.min(a.length, b.length) - 1; i++) {
    if (!a[i].marked || !b[i].marked) continue;
    score += a[i].vowel?.[0] === b[i].vowel?.[0] ? 1 : -1;
  }
  return score;
}

function nounForms(forms) {
  return forms.filter((form) => !looksLikeVerb(form, matchLetters(form.arabic)));
}

/** The glossed noun a plural or dual form is the plural or dual of, by spelling. */
function singularBySpelling(form, glossedNouns) {
  const letters = realize(matchLetters(form.arabic), OPTIONAL_READINGS[0]);
  const keys = singularKeys(letters);
  let best = null;
  for (const other of glossedNouns) {
    const otherLetters = realize(matchLetters(other.arabic), OPTIONAL_READINGS[0]);
    if (!keys.includes(keyOf(otherLetters))) continue;
    const score = vowelAgreement(letters, otherLetters);
    if (!best || score > best.score || (score === best.score && other.count > best.form.count)) {
      best = { form: other, score };
    }
  }
  return best?.form ?? null;
}

/**
 * Gives each gloss-less noun form (the dictionary often leaves plurals bare:
 * مُجْرِمُون, بَيِّنَات, مَلَائِكَة) its singular's meanings, in place. The
 * singular is the glossed form it adds a plural or dual ending to; failing
 * that, the glossed form spelled as the corpus lemma of its Quran words
 * (`words`, shaped like `matchForm`'s word), provided Quran nouns with that
 * lemma match it too. A particle (نَعَمْ, spelled like أَنْعَام's lemma)
 * lends nothing. Verb forms are left alone, since a passive must not read
 * as its active.
 */
export function lendMeanings(forms, words = []) {
  const bare = nounForms(forms.filter((form) => form.meanings.length === 0));
  const glossedNouns = nounForms(
    forms.filter((form) => form.meanings.length > 0 && !endsLikeParticle(form))
  );
  if (bare.length === 0 || glossedNouns.length === 0) return forms;

  const lemmasByForm = new Map();
  const all = { forms };
  for (const word of words) {
    if (word?.grammar?.partOfSpeech !== 'N' || !word.grammar.lemma) continue;
    const form = matchForm(word, all);
    if (!form) continue;
    if (!lemmasByForm.has(form)) lemmasByForm.set(form, new Map());
    const counts = lemmasByForm.get(form);
    counts.set(word.grammar.lemma, (counts.get(word.grammar.lemma) ?? 0) + 1);
  }

  const glossed = { forms: glossedNouns };
  for (const form of bare) {
    let source = singularBySpelling(form, glossedNouns);
    if (!source && lemmasByForm.has(form)) {
      const [lemma] = [...lemmasByForm.get(form)].sort((a, b) => b[1] - a[1])[0];
      const candidate = matchForm(
        { text: lemma, grammar: { lemma, partOfSpeech: 'N', number: 0 } },
        glossed
      );
      if (lemmasByForm.get(candidate)?.has(lemma)) source = candidate;
    }
    if (source) form.meanings = [...source.meanings];
  }
  return forms;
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
