import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  optionSkeleton,
  readsPlural,
  senseWords,
  stemWord,
  storedItemProblem,
  synonymSwap,
  validateGeneration,
} from './quizGenerator.js';

const FIAH_SENSES = senseWords(['community', 'group', 'faction', 'company', 'army', 'fighting company', 'host']);

const fiahCard = {
  root: 'فءي',
  words: [{ text: 'فِئَتَيْنِ', root: 'فءي', gloss: 'two hosts', grammar: { partOfSpeech: 'N' } }],
};

const verbCard = {
  root: 'كتب',
  words: [{ text: 'كَتَبَ', root: 'كتب', gloss: 'wrote', grammar: { partOfSpeech: 'V' } }],
};

test('stemWord folds plurals', () => {
  assert.equal(stemWord('hosts'), 'host');
  assert.equal(stemWord('armies'), 'army');
  assert.equal(stemWord('boxes'), 'box');
  assert.equal(stemWord('glass'), 'glass');
});

test('optionSkeleton blanks root senses and keeps grammar', () => {
  assert.equal(optionSkeleton('Two hosts', FIAH_SENSES), 'two _s');
  assert.equal(optionSkeleton('Two groups', FIAH_SENSES), 'two _s');
  assert.equal(optionSkeleton('A host', FIAH_SENSES), 'a _');
  assert.equal(optionSkeleton('Two fighting companies', FIAH_SENSES), 'two _s');
});

test('a number change carried by the noun is not a swap', () => {
  const senses = senseWords(['disbeliever', 'eye', 'spring']);
  assert.equal(synonymSwap('Disbelievers', 'Disbeliever', senses), false);
  assert.equal(synonymSwap('Two eyes', 'Two eye', senses), false);
  assert.equal(synonymSwap('Two eyes', 'Two springs', senses), true);
});

test('comparative and adverb endings are grammar, not synonyms', () => {
  const senses = senseWords(['small', 'smaller', 'little', 'easy', 'easily']);
  assert.equal(synonymSwap('A small', 'A smaller', senses), false);
  assert.equal(synonymSwap('Easy', 'Easily', senses), false);
  assert.equal(synonymSwap('A small', 'A little', senses), true);
});

test('a root distractor may share the correct answer\'s frame word', () => {
  const card = { root: 'عقم', words: [{ root: 'عقم', grammar: { partOfSpeech: 'N' } }] };
  const result = validateGeneration(
    {
      correct: 'A barren woman',
      rootGloss: 'barrenness',
      rootDistractors: ['A painful woman', 'A merciful woman', 'A clear woman'],
      structureDistractors: ['Barren women', 'The barren woman', 'Two barren women'],
    },
    { card, senses: senseWords(['barren', 'barren woman', 'sterile']) }
  );
  assert.equal(result.ok, true);
});

test('a synonym in the same form is a swap', () => {
  assert.equal(synonymSwap('Two hosts', 'Two groups', FIAH_SENSES), true);
});

test('a grammar change is not a swap', () => {
  assert.equal(synonymSwap('Two hosts', 'A host', FIAH_SENSES), false);
  assert.equal(synonymSwap('Two hosts', 'The hosts', FIAH_SENSES), false);
  assert.equal(synonymSwap('Two hosts', 'Their two hosts', FIAH_SENSES), false);
});

test('validateGeneration rejects a synonym structure distractor', () => {
  const result = validateGeneration(
    {
      correct: 'Two hosts',
      rootGloss: 'group',
      rootDistractors: ['Two books', 'Two days', 'Two signs'],
      structureDistractors: ['Two groups', 'A host', 'The hosts'],
    },
    { card: fiahCard, senses: FIAH_SENSES }
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'synonym-distractor');
});

test('validateGeneration accepts grammar-only structure distractors and unrelated root distractors', () => {
  const result = validateGeneration(
    {
      correct: 'Two hosts',
      rootGloss: 'group',
      rootDistractors: ['Two books', 'Two days', 'Two signs'],
      structureDistractors: ['A host', 'The hosts', 'Their two hosts'],
    },
    { card: fiahCard, senses: FIAH_SENSES }
  );
  assert.equal(result.ok, true);
});

test('validateGeneration rejects a root distractor that uses any sense of the root', () => {
  const result = validateGeneration(
    {
      correct: 'Two hosts',
      rootGloss: 'group',
      rootDistractors: ['Two books', 'Two armies', 'Two signs'],
      structureDistractors: ['A host', 'The hosts', 'Their two hosts'],
    },
    { card: fiahCard, senses: FIAH_SENSES }
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'root-leak');
});

test('verb tense changes are not treated as synonyms', () => {
  const senses = senseWords(['write', 'wrote', 'prescribe', 'decree']);
  const result = validateGeneration(
    {
      correct: 'He wrote',
      rootGloss: 'writing',
      rootDistractors: ['He rode', 'He said', 'He knew'],
      structureDistractors: ['He writes', 'They wrote', 'I wrote'],
    },
    { card: verbCard, senses }
  );
  assert.equal(result.ok, true);
});

const kathiraCard = {
  root: 'كثر',
  words: [{ text: 'كَثِيرَةٌ', root: 'كثر', gloss: 'abundant', grammar: { partOfSpeech: 'N' } }],
};
const kathiraOutput = (correct, structureDistractors) => ({
  correct,
  rootGloss: 'abundance',
  rootDistractors: ['Merciful', 'Clear', 'Forgiving'],
  structureDistractors,
});

test('the correct answer must use a meaning the card shows', () => {
  const shown = ['abundant'];
  const senses = senseWords(shown);
  const paraphrase = validateGeneration(kathiraOutput('A lot', ['The abundant', 'More abundant', 'Its abundant']), {
    card: kathiraCard,
    senses,
    shown,
  });
  assert.equal(paraphrase.ok, false);
  assert.equal(paraphrase.reason, 'off-card-meaning');

  const onCard = validateGeneration(kathiraOutput('Abundant', ['The abundant', 'More abundant', 'Its abundant']), {
    card: kathiraCard,
    senses,
    shown,
  });
  assert.equal(onCard.ok, true);
});

test('structure distractors must reuse the correct answer\'s word', () => {
  const shown = ['abundant'];
  const drift = validateGeneration(kathiraOutput('Abundant', ['Many', 'A lot', 'Their abundance']), {
    card: kathiraCard,
    senses: senseWords(shown),
    shown,
  });
  assert.equal(drift.reason, 'structure-drift');
});

test('gender, numeral and comparative changes keep the word', () => {
  const card = { root: 'رجل', words: [{ root: 'رجل', grammar: { partOfSpeech: 'N' } }] };
  const check = (correct, structureDistractors) =>
    validateGeneration(
      { correct, rootGloss: 'x', rootDistractors: ['A book', 'A day', 'A sign'], structureDistractors },
      { card, senses: senseWords([]), shown: [] }
    );
  assert.equal(check('Two men', ['Two women', 'A man', 'The men']).ok, true);
  assert.equal(check('One', ['Two', 'The one', 'Three']).ok, true);
  assert.equal(check('Easy', ['Easier', 'Easiest', 'The easy']).ok, true);
});

test('another ending of the shown headword counts as on the card', () => {
  const result = validateGeneration(kathiraOutput('Abundance', ['The abundance', 'Abundances', 'Its abundance']), {
    card: kathiraCard,
    senses: senseWords(['abundant']),
    shown: ['abundant'],
  });
  assert.equal(result.ok, true);
});

test('with the card\'s meaning list, any listed meaning is a valid answer and others are synonyms', () => {
  const shown = ['community', 'group', 'faction', 'company', 'army', 'fighting company', 'host'];
  const senses = senseWords(shown);
  const output = (structureDistractors) => ({
    correct: 'Two hosts',
    rootGloss: 'group',
    rootDistractors: ['Two books', 'Two days', 'Two signs'],
    structureDistractors,
  });
  assert.equal(
    validateGeneration(output(['A host', 'The hosts', 'Their two hosts']), { card: fiahCard, senses, shown }).ok,
    true
  );
  const swapped = validateGeneration(output(['Two groups', 'A host', 'The hosts']), { card: fiahCard, senses, shown });
  assert.equal(swapped.reason, 'synonym-distractor');
});

test('related endings and irregular plurals match the shown meaning', () => {
  const check = (correct, shown) =>
    validateGeneration(
      {
        correct,
        rootGloss: 'x',
        rootDistractors: ['A book', 'A day', 'A sign'],
        structureDistractors: [`The ${correct}`, `Their ${correct}`, `My ${correct}`],
      },
      { card: kathiraCard, senses: senseWords(shown), shown }
    );
  assert.equal(check('Merciful', ['mercy, compassion']).ok, true);
  assert.equal(check('Seer', ['one who can see']).ok, true);
  assert.equal(check('Stretched out', ['opened, outstretched']).ok, true);
  assert.equal(check('Men', ['a man; human being']).ok, true);
  assert.equal(check('Master', ['king, sovereign']).reason, 'off-card-meaning');
});

test('a noun matched to verb-only glosses skips the shown-meaning check', () => {
  const result = validateGeneration(kathiraOutput('All together', ['All', 'The all', 'Their all']), {
    card: kathiraCard,
    senses: senseWords([]),
    shown: ['to resolve, to unanimously agree', 'to muster, to gather'],
  });
  assert.equal(result.reason === 'off-card-meaning', false);
});

test('a card with no matched dictionary form skips the shown-meaning check', () => {
  const result = validateGeneration(kathiraOutput('A lot', ['Lots', 'The lot', 'Its lot']), {
    card: kathiraCard,
    senses: senseWords(['lot']),
    shown: [],
  });
  assert.equal(result.ok, true);
});

test('verbs skip the shown-meaning check', () => {
  const result = validateGeneration(
    {
      correct: 'He wrote',
      rootGloss: 'writing',
      rootDistractors: ['He rode', 'He said', 'He knew'],
      structureDistractors: ['He writes', 'They wrote', 'I wrote'],
    },
    { card: verbCard, senses: senseWords(['to write']), shown: ['to write'] }
  );
  assert.equal(result.ok, true);
});

test('readsPlural spots English plurals and leaves singulars alone', () => {
  for (const text of ['Clear proofs', 'Two hosts', 'Men', 'Many clear signs', 'Righteous ones', 'People']) {
    assert.equal(readsPlural(text), true, text);
  }
  for (const text of ['Clear', 'A clear proof', 'Righteous', 'Glorious', 'His book', 'Witness']) {
    assert.equal(readsPlural(text), false, text);
  }
});

const bayyinatCard = {
  root: 'بين',
  words: [
    {
      text: 'بَيِّنَٰتٌ',
      root: 'بين',
      gloss: 'clear proofs',
      grammar: { partOfSpeech: 'N', number: 3, gender: 2 },
    },
  ],
};
const bayyinatOutput = (correct, structureDistractors) => ({
  correct,
  rootGloss: 'clarity',
  rootDistractors: ['Written', 'Merciful', 'Known'],
  structureDistractors,
});

test('a plural word needs a plural answer', () => {
  const shown = ['manifest, sure, evident, clear', 'clear evidence, proof'];
  const opts = { card: bayyinatCard, senses: senseWords([]), shown };
  const singular = validateGeneration(
    bayyinatOutput('Clear', ['Many clear signs', 'The clear', 'Its clear']),
    opts
  );
  assert.equal(singular.reason, 'number-mismatch');
  const plural = validateGeneration(
    bayyinatOutput('Clear proofs', ['A clear proof', 'The clear proofs', 'Their clear proofs']),
    opts
  );
  assert.equal(plural.ok, true);
});

test('"X people" means the same as "X ones"', () => {
  const card = { root: 'بكم', words: [{ root: 'بكم', grammar: { partOfSpeech: 'N', number: 3 } }] };
  const result = validateGeneration(
    {
      correct: 'Dumb ones',
      rootGloss: 'dumbness',
      rootDistractors: ['Blind ones', 'Lame ones', 'Wise ones'],
      structureDistractors: ['A dumb one', 'Dumb people', 'The dumb ones'],
    },
    { card, senses: senseWords([]), shown: [] }
  );
  assert.equal(result.reason, 'same-meaning-distractor');
});

test('a plural adjective after "the" reads as plural', () => {
  const card = { root: 'صلح', words: [{ root: 'صلح', grammar: { partOfSpeech: 'N', number: 3 } }] };
  const result = validateGeneration(
    {
      correct: 'The righteous',
      rootGloss: 'righteousness',
      rootDistractors: ['The merciful', 'The knowing', 'The written'],
      structureDistractors: ['A righteous one', 'Their righteous', 'Two righteous ones'],
    },
    { card, senses: senseWords([]), shown: [] }
  );
  assert.equal(result.reason === 'number-mismatch', false);
});

test('a dual word needs "two"', () => {
  const card = { ...fiahCard, words: [{ ...fiahCard.words[0], grammar: { partOfSpeech: 'N', number: 2 } }] };
  const output = (correct, structureDistractors) => ({
    correct,
    rootGloss: 'group',
    rootDistractors: ['Books', 'Days', 'Signs'],
    structureDistractors,
  });
  assert.equal(
    validateGeneration(output('Hosts', ['A host', 'The hosts', 'Their hosts']), { card, senses: FIAH_SENSES })
      .reason,
    'number-mismatch'
  );
  assert.equal(
    validateGeneration(
      { ...output('Two hosts', ['A host', 'The hosts', 'Their two hosts']), rootDistractors: ['Two books', 'Two days', 'Two signs'] },
      { card, senses: FIAH_SENSES }
    ).ok,
    true
  );
});

test('storedItemProblem flags stored items with a synonym distractor', () => {
  const doc = {
    root: 'فءي',
    questions: {
      rootMeaning: { correct: 'Two hosts', distractors: ['Two books', 'Two days', 'Two signs'] },
      structureMeaning: { correct: 'Two hosts', distractors: ['Two groups', 'A host', 'The hosts'] },
    },
  };
  assert.equal(storedItemProblem(doc, fiahCard, FIAH_SENSES), 'synonym-distractor');
  // Without the root's senses, the swap still fails for not reusing "host".
  assert.equal(storedItemProblem(doc, fiahCard), 'structure-drift');
});
