import mongoose from 'mongoose';

/**
 * A root's Quranic meanings consolidated by a model from its `rootMeaning`
 * document and the Quran counts of its forms: a one-line `short` summary and
 * a list of distinct simple `senses`, most used first. Keyed by corpus root
 * (`أخر`). Written by `scripts/generateRootSummaries.mjs`.
 */
const rootSummarySchema = new mongoose.Schema(
  {
    root: { type: String, required: true },
    short: { type: String, required: true },
    senses: { type: [String], default: [] },
    model: String,
    version: Number,
    inputHash: String,
    generatedAt: Date,
  },
  { collection: 'rootSummary' }
);

rootSummarySchema.index({ root: 1 }, { unique: true });

export const RootSummary = mongoose.model('RootSummary', rootSummarySchema);
