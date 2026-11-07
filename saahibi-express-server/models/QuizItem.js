import mongoose from 'mongoose';

/**
 * One card's quiz questions, generated once and shared by every learner.
 *
 *  - rootMeaning:      "What does X mean?" — same structure, different root
 *                      ("He wrote" vs "He rode"). Tests the root.
 *  - structureMeaning: "What does X mean?" — same root, different structure
 *                      ("He wrote" vs "They will write"). Tests the form.
 *                      Absent for rootless cards (particles, bare pronouns).
 *  - rule:             a grammar question read from morphology ("What is the
 *                      i'raab of X?"). Absent when the card can't answer it.
 *
 * Lesson items are keyed by the card's `phraseRef`; practice items (words a
 * learner was never shown) use `ruleKey: 'practice'` and a plain word ref.
 */

const quizWordSchema = new mongoose.Schema(
  {
    wordNo: Number,
    text: String,
    gloss: String,
    lemma: String,
    root: String,
    partOfSpeech: String,
    features: [String],
  },
  { _id: false }
);

const meaningQuestionSchema = new mongoose.Schema(
  {
    correct: String,
    distractors: [String],
    distractorRoots: [String],
  },
  { _id: false }
);

const ruleQuestionSchema = new mongoose.Schema(
  {
    dimension: String,
    prompt: String,
    wordNo: Number,
    word: String,
    correct: String,
    options: [String],
  },
  { _id: false }
);

const quizItemSchema = new mongoose.Schema(
  {
    ruleKey: { type: String, required: true },
    source: { type: String, enum: ['lesson', 'practice'], default: 'lesson' },
    pool: { type: String, enum: ['lesson', 'reserve', 'practice'], default: 'lesson' },
    phraseRef: { type: String, required: true },
    rootKey: { type: String, default: null },
    surahId: { type: Number, required: true },
    ayahNo: { type: Number, required: true },
    wordNos: { type: [Number], required: true },
    arabic: { type: String, required: true },
    words: { type: [quizWordSchema], default: [] },
    root: { type: String, default: null },
    rootGloss: { type: String, default: null },
    /** Union of the words' salient features (see `FEATURES`). */
    features: { type: [String], default: [] },
    /** Lessons whose structure this item exercises (lesson items: itself). */
    relatedRules: { type: [String], default: [] },
    questions: {
      rootMeaning: { type: meaningQuestionSchema, default: null },
      structureMeaning: { type: meaningQuestionSchema, default: null },
      rule: { type: ruleQuestionSchema, default: null },
    },
    status: {
      type: String,
      enum: ['generated', 'approved', 'rejected'],
      default: 'generated',
    },
    model: { type: String, default: null },
    generatorVersion: { type: Number, default: 0 },
  },
  {
    collection: 'quizitems',
    timestamps: true,
  }
);

quizItemSchema.index({ ruleKey: 1, phraseRef: 1 }, { unique: true });
quizItemSchema.index({ ruleKey: 1, status: 1 });
quizItemSchema.index({ root: 1 });

export const GENERATOR_VERSION = 4;

/** Query fragment for items the current generator produced and nobody rejected. */
export const USABLE_ITEM_FILTER = {
  generatorVersion: GENERATOR_VERSION,
  status: { $ne: 'rejected' },
  'questions.rootMeaning.distractors.2': { $exists: true },
};

export function isCurrentItem(doc) {
  return (
    doc?.generatorVersion === GENERATOR_VERSION &&
    (doc?.questions?.rootMeaning?.distractors?.length ?? 0) === 3
  );
}

export const QuizItem = mongoose.model('QuizItem', quizItemSchema);
