/**
 * Consolidate each root's Quranic meanings into a short summary and a list
 * of distinct simple senses, stored in `rootSummary`.
 *
 *   node scripts/generateRootSummaries.mjs --root أخر --root أمن --dry-run
 *   node scripts/generateRootSummaries.mjs --all
 *   node scripts/generateRootSummaries.mjs --all --force   # ignore stored hashes
 *
 * Model: `ROOT_SUMMARY_MODEL`, default gpt-4.1.
 *
 * The model sees the root's dictionary meanings (`root.meanings`) as context
 * and each Quran form with its count and senses, the same forms the app's
 * meaning bars show. Only senses the Quran uses are kept. A root whose input
 * hasn't changed since its stored summary is skipped, so re-runs are cheap.
 */
import 'dotenv/config';

import { createHash } from 'node:crypto';

import mongoose from 'mongoose';
import OpenAI from 'openai';

import { connectDb } from '../db.js';
import { ensureMorphologyStore } from '../lib/morphologyStore.js';
import { buildFormMeanings, corpusWordsByRoot } from '../lib/rootMeanings.js';
import { docIdForRoot, ensureRootIndex } from '../lib/rootIndex.js';
import { RootMeaning } from '../models/RootMeaning.js';
import { RootSummary } from '../models/RootSummary.js';
import { lendMeanings } from '../../saahibi-app/utils/formMatch.js';

// gpt-4o-mini lists grammatical variants ("to be shown mercy", "more
// merciful") as separate senses; gpt-4.1 merges them.
const MODEL = process.env.ROOT_SUMMARY_MODEL || 'gpt-4.1';
const VERSION = 1;
const CONCURRENCY = 8;
const MAX_SHORT_WORDS = 8;
const MAX_SENSE_WORDS = 7;
const MAX_SENSES = 8;
const MAX_PROMPT_FORMS = 25;
const MAX_FORM_SENSES = 6;
const MAX_CONTEXT_WORDS = 12;
const SAMPLE_ROOTS = ['أخر', 'أمن', 'جنن', 'علم', 'دين', 'عين', 'قول'];
const ARABIC = /[\u0600-\u06FF]/;

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    short: { type: 'string' },
    senses: { type: 'array', items: { type: 'string' } },
  },
  required: ['short', 'senses'],
};

const SYSTEM_PROMPT = `You summarise the meanings of an Arabic root for learners of Quranic Arabic.

You are given the root's word forms that occur in the Quran, each with how often it occurs and its dictionary senses, plus the root's general dictionary meanings as background.

Return:
- senses: the distinct meanings the root carries IN THE QURAN, as simple everyday English, ${MAX_SENSES} at most. Order them by how much Quran usage they cover (a sense carried by frequent forms comes first). Merge near-synonyms into one item ("mercy, compassion"). Each item is at most ${MAX_SENSE_WORDS} words. A simple root may have only one or two.
- short: the 2 or 3 core senses in one line, at most ${MAX_SHORT_WORDS} words, comma-separated, lowercase except names such as God (e.g. "last, other, to delay").

Rules:
- Each item is a different MEANING, not a different grammatical form. Passives, participles ("one who ..."), comparatives ("more ..."), plurals and verb/noun pairs of the same idea are one item: "to show mercy", "to be shown mercy", "merciful" and "more merciful" all belong under "mercy, compassion". Prefer the simplest wording.
- Only include a sense if a Quran form carries it. Use the background meanings only to name or clarify those senses, never to add meanings the listed forms don't have (drop classical-only senses).
- A form listed without senses still occurs in the Quran; infer its meaning from the other forms and the background (for example الآخِرَة is "the Hereafter").
- Verbs as "to ..." ("to know"), nouns and adjectives plainly ("knowledge", "the Hereafter").
- No Arabic, no transliteration, no parentheses, no notes, no religious commentary.

Return JSON only.`;

function parseArgs(argv) {
  const args = { roots: [], all: false, force: false, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') args.all = true;
    else if (arg === '--root') args.roots.push(argv[++i]);
    else if (arg === '--force') args.force = true;
    else if (arg === '--dry-run') args.dryRun = true;
  }
  return args;
}

function wordCount(text) {
  return String(text ?? '').split(/\s+/).filter(Boolean).length;
}

/** What the model is given for a root; also hashed to detect changes. */
function buildInput(root, doc, words) {
  const forms = lendMeanings(buildFormMeanings(doc.root?.forms), words)
    .slice(0, MAX_PROMPT_FORMS)
    .map((f) => ({
      arabic: f.arabic,
      count: f.count,
      senses: f.meanings.slice(0, MAX_FORM_SENSES),
    }));
  const context = (doc.root?.meanings ?? [])
    .map((m) => String(m ?? '').trim())
    .filter((m) => m && wordCount(m) <= MAX_CONTEXT_WORDS);
  return {
    root,
    transliteration: doc.root?.transliteration ?? '',
    context,
    forms,
  };
}

function buildUserPrompt(input) {
  const formLines = input.forms
    .map(
      (f) =>
        `- ${f.arabic} — ${f.count}× — ${f.senses.length ? f.senses.join('; ') : '(no senses listed)'}`
    )
    .join('\n');
  return `Root: ${input.root} (${input.transliteration})
Background dictionary meanings: ${input.context.join('; ') || 'none'}

Quran forms, most frequent first:
${formLines}`;
}

function hashInput(input) {
  return createHash('sha1')
    .update(JSON.stringify({ input, model: MODEL, version: VERSION }))
    .digest('hex');
}

function cleanText(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[.;]+$/, '')
    .trim();
}

/** `{ ok, value }` or `{ ok: false, reason }`. */
function validateSummary(output) {
  const short = cleanText(output?.short);
  const seen = new Set();
  const senses = [];
  for (const raw of output?.senses ?? []) {
    const sense = cleanText(raw);
    const key = sense.toLowerCase();
    if (!sense || seen.has(key)) continue;
    seen.add(key);
    senses.push(sense);
  }
  if (!short || senses.length === 0) return { ok: false, reason: 'empty' };
  if (senses.length > MAX_SENSES) return { ok: false, reason: 'too many senses' };
  const all = [short, ...senses];
  if (all.some((t) => ARABIC.test(t))) return { ok: false, reason: 'arabic' };
  if (all.some((t) => /[()[\]]/.test(t))) return { ok: false, reason: 'parentheses' };
  if (wordCount(short) > MAX_SHORT_WORDS) return { ok: false, reason: 'short too long' };
  if (senses.some((s) => wordCount(s) > MAX_SENSE_WORDS)) {
    return { ok: false, reason: 'sense too long' };
  }
  return { ok: true, value: { short, senses } };
}

let client = null;

async function callModel(input, retryNote) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set');
  if (!client) client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(input) },
  ];
  if (retryNote) messages.push({ role: 'user', content: retryNote });
  const completion = await client.chat.completions.create({
    model: MODEL,
    temperature: 0.2,
    messages,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'root_summary', strict: true, schema: OUTPUT_SCHEMA },
    },
  });
  const content = completion.choices?.[0]?.message?.content;
  if (!content) throw new Error('Empty model response');
  return JSON.parse(content);
}

async function summarise(input) {
  let checked = validateSummary(await callModel(input));
  if (checked.ok) return checked;
  const note =
    `Your previous answer was rejected (${checked.reason}). Follow the limits exactly: ` +
    `short at most ${MAX_SHORT_WORDS} words, at most ${MAX_SENSES} senses of at most ` +
    `${MAX_SENSE_WORDS} words each, English only, no parentheses.`;
  checked = validateSummary(await callModel(input, note));
  return checked;
}

async function runPool(items, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.all && args.roots.length === 0) {
    console.error('Pass --all or one or more --root <letters>.');
    process.exit(1);
  }

  await connectDb();
  await Promise.all([ensureRootIndex(), ensureMorphologyStore()]);
  const wordsByRoot = corpusWordsByRoot();

  const roots = args.all
    ? [...wordsByRoot.keys()].sort((a, b) => wordsByRoot.get(b).length - wordsByRoot.get(a).length)
    : args.roots;

  const stored = new Map(
    (await RootSummary.find({ root: { $in: roots } }, { root: 1, inputHash: 1 }).lean()).map(
      (d) => [d.root, d.inputHash]
    )
  );

  const results = new Map();
  const stats = { generated: 0, skipped: 0, noDictionary: 0, failed: [] };

  await runPool(roots, async (root) => {
    const id = docIdForRoot(root);
    if (!id) {
      stats.noDictionary += 1;
      return;
    }
    const doc = await RootMeaning.findById(id).lean();
    const input = buildInput(root, doc, wordsByRoot.get(root) ?? []);
    if (input.forms.length === 0) {
      stats.noDictionary += 1;
      return;
    }
    const inputHash = hashInput(input);
    if (!args.force && stored.get(root) === inputHash) {
      stats.skipped += 1;
      return;
    }

    try {
      const checked = await summarise(input);
      if (!checked.ok) {
        stats.failed.push(`${root}: ${checked.reason}`);
        return;
      }
      results.set(root, checked.value);
      stats.generated += 1;
      if (!args.dryRun) {
        await RootSummary.updateOne(
          { root },
          {
            $set: {
              ...checked.value,
              model: MODEL,
              version: VERSION,
              inputHash,
              generatedAt: new Date(),
            },
          },
          { upsert: true }
        );
      }
      if (stats.generated % 50 === 0) {
        console.log(`[root-summaries] ${stats.generated}/${roots.length} generated`);
      }
    } catch (err) {
      stats.failed.push(`${root}: ${err?.message ?? err}`);
    }
  });

  const show = args.all ? SAMPLE_ROOTS.filter((r) => results.has(r)) : [...results.keys()];
  for (const root of show) {
    const { short, senses } = results.get(root);
    console.log(`\n${root}  —  ${short}`);
    for (const sense of senses) console.log(`   • ${sense}`);
  }

  console.log(
    `\n[root-summaries] ${stats.generated} generated${args.dryRun ? ' (dry run, not saved)' : ''}, ` +
      `${stats.skipped} unchanged, ${stats.noDictionary} without dictionary forms, ` +
      `${stats.failed.length} failed`
  );
  for (const line of stats.failed) console.log(`   failed ${line}`);
}

main()
  .then(() => mongoose.disconnect())
  .catch(async (err) => {
    console.error(err);
    await mongoose.disconnect();
    process.exit(1);
  });
