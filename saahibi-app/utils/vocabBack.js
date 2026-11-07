/**
 * The vocab browser claims swipe and hardware back while a root page is open,
 * so back returns to the grid instead of closing the sheet or leaving the
 * Vocab tab. App.goBack asks here first. Only one browser owns it at a time.
 */
let handler = null;

export function registerVocabBack(next) {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export function consumeVocabBack() {
  if (!handler) return false;
  handler();
  return true;
}
