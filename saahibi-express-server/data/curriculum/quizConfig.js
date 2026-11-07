/**
 * How each lesson is quizzed. Attached to every rule as `rule.quiz`.
 *
 *   - ruleDimension: the grammar axis the inline rule question asks about.
 *                    Answers come straight from morphology, never a model.
 *   - ruleTarget:    which word on the card the rule question points at —
 *                    'rooted' (first content word, the default), 'first',
 *                    'last', or 'any' (one eligible word picked per card).
 *   - ruleOptions:   the answer choices, in display order (defaults to the
 *                    dimension's own list).
 *   - teaches:       word features the lesson introduces. Practice combines
 *                    features from separate finished lessons to find Quran
 *                    words the learner can decode but has never been shown.
 */

export const RULE_DIMENSIONS = {
  pos: {
    label: 'Word type',
    prompt: 'What kind of word is {word}?',
    options: ['Ism', "Fi'l", 'Harf'],
  },
  case: {
    label: "I'raab",
    prompt: "What is the i'raab of {word}?",
    options: ['Marfu', 'Mansub', 'Majrur'],
  },
  gender: {
    label: 'Jins',
    prompt: 'Is {word} masculine or feminine?',
    options: ['Masculine', 'Feminine'],
  },
  number: {
    label: "'Adad",
    prompt: 'Is {word} one, two, or many?',
    options: ['Singular', 'Dual', 'Plural'],
  },
  definiteness: {
    label: "Wus'at",
    prompt: 'Is {word} definite or indefinite?',
    options: ["Definite (ma'rifah)", 'Indefinite (nakirah)'],
  },
};

/** Word features that can be combined in practice, with learner-facing names. */
export const FEATURES = {
  case: "I'raab endings",
  feminine: 'Feminine',
  dual: 'Dual',
  plural: 'Plural',
  definite: 'Definite (ال)',
  possessive: 'Possessive pronoun',
  jarPrefix: 'Attached preposition',
};

const CASE = { ruleDimension: 'case' };
const CASE_FIRST = { ruleDimension: 'case', ruleTarget: 'first' };
const CASE_LAST = { ruleDimension: 'case', ruleTarget: 'last' };
const CASE_ANY = { ruleDimension: 'case', ruleTarget: 'any' };
const GENDER = { ruleDimension: 'gender' };
const GENDER_LAST = { ruleDimension: 'gender', ruleTarget: 'last' };
const NUMBER = { ruleDimension: 'number' };
const NUMBER_FIRST = { ruleDimension: 'number', ruleTarget: 'first' };
const NUMBER_LAST = { ruleDimension: 'number', ruleTarget: 'last' };
const DEF = { ruleDimension: 'definiteness' };
const DEF_LAST = { ruleDimension: 'definiteness', ruleTarget: 'last' };
const DEF_ANY = { ruleDimension: 'definiteness', ruleTarget: 'any' };

const possessive = { ...CASE_FIRST, teaches: ['possessive'] };

/** No inline quiz and no practice questions. The lesson ends when its cards are read. */
const NONE = { ruleDimension: null, quizzes: false };

export const QUIZ_CONFIG = {
  // Types of the word — read the cards; nothing is quizzed yet.
  'single-word-ism': NONE,
  'single-word-fil': NONE,
  'single-word-harf': NONE,
  'ayahs-with-vpn': NONE,

  // I'rab and fixed endings
  'tanween-irab': { ...CASE, teaches: ['case'] },
  // Mansub and majrur share one ending, so the lesson never asks which i'raab.
  'ghair-munsarif': { ruleDimension: null },
  // Fixed nouns never change their ending, so the lesson never asks which i'raab.
  'mabni-asma': { ruleDimension: null },

  // Masculine and feminine
  'feminine-nouns': { ...GENDER, teaches: ['feminine'] },
  'feminine-irab': CASE,
  'fatha-hamza-damma': GENDER,
  'fatha-hamza-indef': GENDER,
  'fatha-yaa-feminines': GENDER,
  'feminine-by-meaning': GENDER,

  // One, two, many
  'dual-nouns-intro': { ...NUMBER, teaches: ['dual'] },
  'male-plural-intro': { ...NUMBER, teaches: ['plural'] },
  'female-plural-intro': { ...NUMBER, teaches: ['plural'] },
  'broken-plurals': { ...NUMBER, teaches: ['plural'] },

  // Definite and indefinite
  'marifa-nakira': { ...DEF, teaches: ['definite'] },
  'al-nom-indef': DEF_ANY,

  // Pronoun sentences: the predicate after the pronoun is marfu
  'huwa-indef': CASE_LAST,
  'hiya-indef': CASE_LAST,
  'anta-indef': CASE_LAST,
  'antum-actpcpl': CASE_LAST,
  'ana-indef': CASE_LAST,
  'nahnu-actpcpl': CASE_LAST,

  // Demonstratives: what the pointing word points at
  'hatha-indef': GENDER_LAST,
  'hathihi-indef': GENDER_LAST,
  'hathihi-plural': NUMBER_LAST,
  'hathani-nom': NUMBER_LAST,
  'haulai-indef': NUMBER_LAST,
  'dhalika-indef': GENDER_LAST,
  'dhanika-nom': NUMBER_LAST,
  'tilka-sing-indef': GENDER_LAST,
  'tilka-plural-indef': NUMBER_LAST,
  'ulaaika-indef': NUMBER_LAST,

  // Mawsuf and sifah
  'mawsuf-sifah': CASE_ANY,
  'mawsuf-sifah-plural': GENDER_LAST,
  'mubtada-khabar-sifah': CASE_ANY,
  'mubtada-sifah-khabar': CASE_ANY,

  // Demonstrative compound
  'murakkab-ishara': DEF_LAST,
  'hathihi-plural-ghayr-aaqil': NUMBER_LAST,
  'murakkab-ishara-mubtada-khabar': CASE_ANY,
  'murakkab-ishara-sifat': CASE_ANY,

  // Idafa basics: the mudaf ilayhi is majrur
  'idafa-male-sing': CASE_LAST,
  'idafa-female-sing': CASE_LAST,
  'idafa-mubtada-khabar': CASE_ANY,
  'idafa-dual-mubtada-khabar': NUMBER_FIRST,
  'mubtada-khabar-idafa': CASE_ANY,
  'kullu-indef': DEF_LAST,
  'kullu-def': DEF_LAST,

  // Idafa with duals and plurals
  'idafa-dual-male': NUMBER_LAST,
  'idafa-plural-male': NUMBER_LAST,
  'idafa-dual-female': NUMBER_LAST,
  'idafa-plural-female': NUMBER_LAST,
  'idafa-muzaf-dual-male': NUMBER_FIRST,
  'idafa-muzaf-dual-female': NUMBER_FIRST,
  'idafa-muzaf-plural-male': NUMBER_FIRST,
  'idafa-muzaf-plural-female': NUMBER_FIRST,
  'idafa-muzaf-plural-male-saalim': NUMBER_FIRST,
  'idafa-muzaf-plural-female-saalim': NUMBER_FIRST,

  // Idafa with pronouns
  'idafa-pronoun-his': possessive,
  'idafa-pronoun-her': possessive,
  'idafa-pronoun-your-m-sing': possessive,
  'idafa-pronoun-your-f-sing': possessive,
  'idafa-pronoun-their-dual': possessive,
  'idafa-pronoun-your-dual': possessive,
  'idafa-pronoun-their-m-pl': possessive,
  'idafa-pronoun-their-f-pl': possessive,
  'idafa-pronoun-your-m-pl': possessive,
  'idafa-pronoun-your-f-pl': possessive,
  'idafa-pronoun-my': possessive,
  'idafa-pronoun-our': possessive,
  'idafa-zameer-khabar': CASE_ANY,
  'mubtada-khabar-idafa-zameer': CASE_ANY,

  // Pronoun sound changes
  'idafa-pronoun-hu-fatha-dammah': CASE_FIRST,
  'idafa-pronoun-hi-kasra': CASE_FIRST,
  'idafa-pronoun-hi-ya': CASE_FIRST,
  'idafa-pronoun-hu-sukoon': CASE_FIRST,
  'idafa-pronoun-hima': CASE_FIRST,
  'idafa-pronoun-him': CASE_FIRST,
  'idafa-pronoun-hinna': CASE_FIRST,
  'idafa-ya-fatha-after-alif': CASE_FIRST,
  'idafa-ya-shadda-two-yas': CASE_FIRST,
  'idafa-ya-fatha-joining-next': CASE_FIRST,

  // The five nouns: their i'rab shows in the long vowel
  'idafa-asma-ab': CASE_FIRST,
  'idafa-asma-akh': CASE_FIRST,
  'idafa-asma-ham': CASE_FIRST,
  'idafa-asma-fam': CASE_FIRST,
  'idafa-asma-dhu': CASE_FIRST,

  // Complex idafa
  'idafa-complex': CASE_ANY,
  'idafa-mudaf-sifah': CASE_ANY,
  'idafa-mudaf-ilayhi-sifah': CASE_ANY,
  'idafa-ishara-mudaf': CASE_ANY,
  'idafa-ishara-mudaf-ilayhi': CASE_ANY,

  // Jar and majrur: the noun after the preposition is majrur
  'murrakkab-jaari-bi': { ...CASE_LAST, teaches: ['jarPrefix'] },
  'murrakkab-jaari-bi-two': CASE_ANY,
  'murrakkab-jaari-bi-idafa': CASE_ANY,
  'jar-ta': CASE_LAST,
  'jar-wa': CASE_LAST,
};

const DEFAULT_CONFIG = { ruleDimension: 'case', ruleTarget: 'rooted', teaches: [] };

export function quizConfigFor(ruleKey) {
  const own = QUIZ_CONFIG[ruleKey] ?? {};
  const config = { ...DEFAULT_CONFIG, ...own };
  config.ruleOptions =
    own.ruleOptions ?? RULE_DIMENSIONS[config.ruleDimension]?.options ?? [];
  config.teaches = [...(own.teaches ?? [])];
  return config;
}
