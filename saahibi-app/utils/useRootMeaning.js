import { useEffect, useState } from 'react';

import { fetchRootMeaning } from './rootMeaning';

const MAX_SHORT_MEANINGS = 2;

function cleanGloss(text) {
  return String(text ?? '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * "to know, world": the root's consolidated summary when one has been
 * generated, else the leading meanings of its most used form.
 */
export function shortMeaning(data) {
  const summary = String(data?.summary?.short ?? '').trim();
  if (summary) return summary;
  const forms = Array.isArray(data?.forms) ? data.forms : [];
  const top = [...forms]
    .filter((f) => (f?.meanings ?? []).length > 0)
    .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))[0];
  let parts = top ? top.meanings.map(cleanGloss) : [];
  if (parts.length === 0) {
    parts = [...(data?.cloud ?? [])]
      .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
      .map((item) => cleanGloss(item?.text));
  }
  const unique = [...new Set(parts.filter(Boolean))];
  return unique.slice(0, MAX_SHORT_MEANINGS).join(', ') || null;
}

/** Root header (letters, transliteration, forms) for a compact root. */
export function useRootMeaning(root) {
  const [state, setState] = useState({ loading: Boolean(root), data: null });
  useEffect(() => {
    if (!root) {
      setState({ loading: false, data: null });
      return undefined;
    }
    let cancelled = false;
    fetchRootMeaning({ root }).then((data) => {
      if (!cancelled) setState({ loading: false, data });
    });
    return () => {
      cancelled = true;
    };
  }, [root]);
  return state;
}
