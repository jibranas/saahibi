import { readFile } from 'node:fs/promises';
import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';

/**
 * The static Quran corpus (morphology, word translations, root dictionary),
 * exported from Mongo by `scripts/export-corpus-snapshot.mjs` and shipped with
 * the deploy.
 *
 * A cold serverless instance has 60 seconds to answer, and pulling these
 * collections from Atlas takes minutes; reading them from disk takes seconds.
 * The Mongo loaders remain as a fallback for when a file is missing.
 *
 * Tabular snapshots are stored as `{ fields, rows }`, with each row an array
 * of values in `fields` order, so field names aren't repeated 130k times.
 */

const gunzipAsync = promisify(gunzip);

export const SNAPSHOT_DIR = new URL('../data/corpus/', import.meta.url);

export function snapshotUrl(name) {
  return new URL(`${name}.json.gz`, SNAPSHOT_DIR);
}

/** Parsed snapshot `name`, or null when it hasn't been exported. */
export async function readSnapshot(name) {
  let compressed;
  try {
    compressed = await readFile(snapshotUrl(name));
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
  return JSON.parse((await gunzipAsync(compressed)).toString('utf8'));
}

/** Rebuild plain objects from a `{ fields, rows }` snapshot, omitting nulls. */
export function rowsToObjects({ fields, rows }) {
  return rows.map((row) => {
    const obj = {};
    for (let i = 0; i < fields.length; i += 1) {
      if (row[i] != null) obj[fields[i]] = row[i];
    }
    return obj;
  });
}
