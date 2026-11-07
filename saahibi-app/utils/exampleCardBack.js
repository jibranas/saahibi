/**
 * The example card in view can claim swipe and hardware back while its
 * root-meaning or Quran face is showing. App.goBack asks here before it
 * leaves the lesson. Only one card owns the handler at a time.
 */
let handler = null;

export function registerExampleCardBack(next) {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export function consumeExampleCardBack() {
  if (!handler) return false;
  handler();
  return true;
}
