/**
 * Roots each lesson shows first, in order. The same few roots recur across the
 * opening chapters so a learner keeps meeting the same three letters in a new
 * form — رَحِيم, then رَحْمَة, then رُحَمَاء — and can read each one from the
 * pattern the lesson just taught.
 *
 * Each entry is `{ root, lemma? }`. `root` is spelled as the corpus spells it
 * (hamza seats are folded when matching). `lemma`, when set, puts that lemma's
 * cards first within the root. Lessons not listed keep their own order, and
 * the per-lesson root cap in `exampleRootLimit` still applies.
 */

const r = (root, lemma) => (lemma ? { root, lemma } : { root });

export const FEATURED_ROOTS = {
  'single-word-ism': [
    r('رحم', 'رَحْمَة'),
    r('جنن', 'جَنَّة'),
    r('أمن', 'مُؤْمِن'),
    r('شهد', 'شَهِيد'),
    r('عبد', 'عَبْد'),
    r('كفر', 'كافِر'),
    r('أيي', 'آيَة'),
  ],
  'single-word-fil': [
    r('أمن', 'آمَنَ'),
    r('كفر', 'كَفَرَ'),
    r('رحم', 'رَحِمَ'),
    r('شهد', 'شَهِدَ'),
    r('عبد', 'عَبَدَ'),
    r('غفر', 'غَفَرَ'),
  ],
  'tanween-irab': [
    r('شهد'),
    r('رحم'),
    r('غفر'),
    r('كفر'),
    r('أيي'),
    r('بين'),
  ],
  'feminine-nouns': [
    r('رحم'),
    r('جنن', 'جَنَّة'),
    r('أمن', 'مُؤْمِنَة'),
    r('كفر'),
    r('شهد'),
    r('أيي'),
    r('غفر'),
    r('نسو'),
    r('ذكر'),
  ],
  'feminine-irab': [
    r('أمن'),
    r('جنن'),
    r('رحم'),
    r('أيي'),
    r('بين'),
    r('غفر'),
  ],
  'fatha-hamza-damma': [r('بيض'), r('صفر')],
  'fatha-hamza-indef': [r('نسو'), r('بيض'), r('ضرر')],
  'fatha-yaa-feminines': [r('ذكر'), r('أخر'), r('بشر'), r('قرب')],
  'feminine-by-meaning': [r('عين')],
  'dual-nouns-intro': [
    r('جنن'),
    r('عين'),
    r('أمن'),
    r('شهد'),
    r('عبد'),
    r('أخر'),
    r('طوف'),
  ],
  'male-plural-intro': [r('أمن'), r('كفر'), r('عبد'), r('أخر'), r('شرك')],
  'female-plural-intro': [r('جنن'), r('أيي'), r('بين')],
  'broken-plurals': [
    r('عبد'),
    r('كفر'),
    r('شهد'),
    r('رحم'),
    r('عين'),
    r('أخر'),
    r('بيض'),
  ],
  'marifa-nakira': [r('جنن'), r('رحم'), r('أمن'), r('أيي'), r('كفر')],
  'al-nom-indef': [r('أمن'), r('أخر'), r('حسن')],
};

export function featuredRootsFor(ruleKey) {
  return FEATURED_ROOTS[ruleKey] ?? [];
}
