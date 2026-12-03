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
 */
export async function fetchLessonQuiz(ruleKey) {
  const res = await fetch(`${getApiBaseUrl()}/api/quiz/lesson/${encodeURIComponent(ruleKey)}`, {
    cache: 'no-store',
  });
  return readJson(res);
}

/**
 * One practice sitting: `{ questions: [{ kind, type, item }] }`.
 * `body`: `{ completedRules, knownRoots, knownLemmas, weak, seenRefs, recentIds }`.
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
