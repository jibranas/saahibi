/**
 * Exports the static Quran corpus from Mongo into `data/corpus/*.json.gz`,
 * which the server loads from disk instead of querying Atlas on every cold
 * start (see `lib/corpusSnapshot.js`).
 *
 * Regenerate and commit whenever the morphology, translations or rootMeaning
 * collections change:
 *
 *   npm run export-corpus --prefix saahibi-express-server
 */
import 'dotenv/config';

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import mongoose from 'mongoose';

import { connectDb } from '../db.js';
import { SNAPSHOT_DIR, snapshotUrl } from '../lib/corpusSnapshot.js';
import { MUSHAF_ORDER, SEGMENT_PROJECTION } from '../lib/morphologyStore.js';
import { Morphology } from '../models/Morphology.js';
import { RootMeaning } from '../models/RootMeaning.js';
import { Translation } from '../models/Translation.js';

function toTable(docs, fields) {
  return {
    fields,
    rows: docs.map((doc) => fields.map((field) => doc[field] ?? null)),
  };
}

function write(name, data, count) {
  const compressed = gzipSync(JSON.stringify(data), { level: 9 });
  writeFileSync(snapshotUrl(name), compressed);
  console.log(
    `[corpus] ${name}: ${count} docs, ${(compressed.length / 1e6).toFixed(2)}MB`
  );
}

async function exportMorphology() {
  const fields = Object.keys(SEGMENT_PROJECTION).filter((f) => f !== '_id');
  const docs = await Morphology.find({}, SEGMENT_PROJECTION)
    .sort(MUSHAF_ORDER)
    .lean();
  write('morphology', toTable(docs, fields), docs.length);
}

async function exportTranslations() {
  const fields = ['surah', 'ayah', 'word', 'translations'];
  const docs = await Translation.find(
    {},
    { _id: 0, surah: 1, ayah: 1, word: 1, translations: 1 }
  ).lean();
  write('translations', toTable(docs, fields), docs.length);
}

/** Only the fields `rootIndex.js` and `phraseForms.js` build from. */
async function exportRootMeanings() {
  const docs = await RootMeaning.find(
    {},
    { 'root.letters': 1, 'root.total_occurrences': 1, 'root.forms.arabic': 1 }
  ).lean();
  const slim = docs.map((doc) => ({
    _id: String(doc._id),
    root: {
      letters: doc.root?.letters,
      total_occurrences: doc.root?.total_occurrences,
      forms: (doc.root?.forms ?? []).map((form) => ({ arabic: form?.arabic })),
    },
  }));
  write('rootMeanings', slim, slim.length);
}

async function main() {
  if (!process.env.MONGODB_URI?.trim()) {
    throw new Error('MONGODB_URI is required to export the corpus');
  }
  await connectDb();
  mkdirSync(fileURLToPath(SNAPSHOT_DIR), { recursive: true });

  await Promise.all([
    exportMorphology(),
    exportTranslations(),
    exportRootMeanings(),
  ]);
}

main()
  .catch((err) => {
    console.error('[corpus] export failed:', err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
