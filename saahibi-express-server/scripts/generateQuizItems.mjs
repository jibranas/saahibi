/**
 * Fill in missing quiz items for one rule or for every available rule.
 *
 *   node scripts/generateQuizItems.mjs --rule tanween-irab
 *   node scripts/generateQuizItems.mjs --all
 *   node scripts/generateQuizItems.mjs --all --max 10     # at most 10 new per rule
 *   node scripts/generateQuizItems.mjs --all --revalidate # re-check stored items, regenerate failures
 *   node scripts/generateQuizItems.mjs --all --revalidate --dry-run # only list failures
 *   node scripts/generateQuizItems.mjs --all --revalidate --practice # lessons and practice-only items
 *   node scripts/generateQuizItems.mjs --all --revalidate --skip <phraseRef> # leave one item alone
 *
 * Covers each lesson's shown cards and its reserve (the roots past the
 * 10-root cap). Only cards without a current item are sent to the model, so
 * re-running is cheap. The script boots the app on an ephemeral port because
 * cards are read back through the lesson endpoints (so hidden examples stay
 * hidden and phraseRefs match what the app sees).
 */
import 'dotenv/config';

import app from '../app.js';
import { connectDb, isDbConnected } from '../db.js';
import { ensureQuizItemsForRule, revalidatePractice, revalidateRule } from '../lib/quizGenerator.js';
import { RULES } from '../lib/ruleCatalog.js';

function parseArgs(argv) {
  const args = { rules: [], all: false, max: Infinity, revalidate: false, dryRun: false, practice: false, skip: new Set() };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') args.all = true;
    else if (arg === '--rule') args.rules.push(argv[++i]);
    else if (arg === '--max') args.max = Number(argv[++i]) || Infinity;
    else if (arg === '--revalidate') args.revalidate = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--practice') args.practice = true;
    else if (arg === '--skip') args.skip.add(argv[++i]);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const practiceOnly = args.revalidate && args.practice;
  if (!args.all && args.rules.length === 0 && !practiceOnly) {
    console.error(
      'Usage: generateQuizItems.mjs (--rule <key> | --all) [--max n] [--revalidate [--practice] [--dry-run]]'
    );
    process.exit(1);
  }

  await connectDb();
  if (!isDbConnected()) {
    console.error('MONGODB_URI is required');
    process.exit(1);
  }

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const keys = args.all
    ? RULES.filter((r) => r.status === 'available' && r.endpoint).map((r) => r.key)
    : args.rules;

  if (args.revalidate) {
    let failed = 0;
    let fixed = 0;
    let hidden = 0;
    for (const ruleKey of args.practice ? [...keys, 'practice'] : keys) {
      try {
        const result =
          ruleKey === 'practice'
            ? await revalidatePractice({ dryRun: args.dryRun, skip: args.skip })
            : await revalidateRule(ruleKey, { baseUrl, dryRun: args.dryRun, skip: args.skip });
        for (const { doc, reason, detail } of result.failures ?? []) {
          console.log(
            `[quiz] ${ruleKey} ${doc.arabic} ${doc.phraseRef} (${reason}): ${detail ?? doc.questions.rootMeaning.correct}`
          );
        }
        failed += result.failed;
        fixed += result.fixed;
        hidden += result.hidden;
        if (result.checked > 0) {
          console.log(
            `[quiz] ${ruleKey}: ${result.checked} checked, ${result.failed} failed, ${result.fixed} fixed, ${result.hidden} hidden`
          );
        }
      } catch (err) {
        console.error(`[quiz] ${ruleKey}: ${err?.message ?? err}`);
      }
    }
    console.log(`[quiz] revalidate done: ${failed} failed, ${fixed} fixed, ${hidden} hidden`);
    server.close();
    process.exit(0);
  }

  let totalGenerated = 0;
  for (const ruleKey of keys) {
    const startedAt = Date.now();
    try {
      const result = await ensureQuizItemsForRule(ruleKey, {
        maxGenerate: args.max,
        baseUrl,
        onProgress: ({ generated, remaining }) => {
          process.stdout.write(`\r[quiz] ${ruleKey}: ${generated} generated, ${remaining} to go   `);
        },
      });
      totalGenerated += result.generated;
      process.stdout.write('\r');
      console.log(
        `[quiz] ${ruleKey}: ${result.lessonCards} shown + ${result.poolSize - result.lessonCards} reserve, had ${result.existing}, ` +
          `+${result.generated} generated, ${result.skipped} skipped, ` +
          `${result.remaining} remaining (${Date.now() - startedAt}ms)`
      );
    } catch (err) {
      console.error(`[quiz] ${ruleKey}: ${err?.message ?? err}`);
    }
  }

  console.log(`[quiz] done: ${totalGenerated} new items`);
  server.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
