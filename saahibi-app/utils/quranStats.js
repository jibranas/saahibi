import { useEffect, useState } from 'react';

import { getApiBaseUrl } from './api';

let cached = null;
let inflight = null;

/**
 * Quran-wide totals: `{ words, distinctWords, roots, rootWords }`.
 * Fetched once per app session; null until loaded or on network error.
 */
export function fetchQuranStats() {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch(`${getApiBaseUrl()}/api/quran-stats`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        cached = data;
        return data;
      })
      .catch(() => null)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function useQuranStats() {
  const [stats, setStats] = useState(cached);
  useEffect(() => {
    if (stats) return undefined;
    let alive = true;
    fetchQuranStats().then((data) => {
      if (alive && data) setStats(data);
    });
    return () => {
      alive = false;
    };
  }, [stats]);
  return stats;
}

/** Percent with enough precision that small early progress isn't shown as 0%. */
export function formatPercent(part, total) {
  if (!total) return '0%';
  const pct = (part / total) * 100;
  if (pct === 0) return '0%';
  if (pct < 1) return `${pct.toFixed(2)}%`;
  if (pct < 10) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

export function formatCount(n) {
  return Number(n ?? 0).toLocaleString('en-US');
}
