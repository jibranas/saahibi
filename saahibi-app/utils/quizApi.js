import { getApiBaseUrl } from './api';

/** Client for `/api/quiz`. */

async function readJson(res) {
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return res.json();
}

/**
 * A lesson's quiz items: `{ items: { [phraseRef]: item }, pending }`, covering
 * the shown cards and the reserve. `pending` means more are being generated.
 * `doneRules` (finished lessons) add grammar questions and words from those
 * lessons; `knownRoots` (the learner's Vocab roots) favour words that are
 * new forms of those roots.
 */
export async function fetchLessonQuiz(ruleKey, doneRules = [], knownRoots = []) {
  const params = [];
  if (doneRules.length > 0) params.push(`done=${encodeURIComponent(doneRules.join(','))}`);
  if (knownRoots.length > 0) params.push(`known=${encodeURIComponent(knownRoots.join(','))}`);
  const query = params.length > 0 ? `?${params.join('&')}` : '';
  const res = await fetch(
    `${getApiBaseUrl()}/api/quiz/lesson/${encodeURIComponent(ruleKey)}${query}`,
    { cache: 'no-store' }
  );
  return readJson(res);
}

/**
 * One practice sitting: `{ questions: [{ kind, type, item }] }`.
 * `body`: `{ completedRules, knownRoots, weak, seenRefs, recentIds }`.
 */
export async function fetchPractice(body) {
  const res = await fetch(`${getApiBaseUrl()}/api/quiz/practice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  return readJson(res);
}
