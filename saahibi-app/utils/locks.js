import { CHAPTERS, getLessonsForChapter } from '../data/chapters';

/**
 * Which chapters and lessons are open.
 *
 *  - The first visible chapter is entirely open (every lesson unlocked) and
 *    never blocks: the second chapter is always unlocked too. Every chapter
 *    after that unlocks once every lesson in the chapter before it is
 *    complete.
 *  - Inside a later chapter the first lesson is open, and each later one
 *    opens once the lesson before it is complete.
 *  - Hidden lessons and chapters, and lessons that aren't `available` yet,
 *    never block progress.
 *
 * Returns `{ chapters: { [key]: { unlocked, complete, done, total } },
 *            lessons: { [key]: { unlocked, complete } } }`.
 */
export function buildLocks(lessonsProgress, { hiddenRuleKeys, hiddenChapterKeys } = {}) {
  const hiddenChapters = hiddenChapterKeys ?? new Set();
  const isComplete = (key) => Boolean(lessonsProgress?.[key]?.completedAt);
  const chapters = {};
  const lessons = {};

  let prevChapterComplete = true;
  let first = true;
  for (const chapter of CHAPTERS) {
    if (hiddenChapters.has(chapter.key)) continue;
    const openChapter = first;
    const chapterUnlocked = first || prevChapterComplete;
    first = false;

    const units = getLessonsForChapter(chapter.key, hiddenRuleKeys).map((rule) => ({
      key: rule.key,
      blocking: rule.status === 'available',
    }));

    let prevComplete = true;
    let done = 0;
    let total = 0;
    for (const unit of units) {
      const complete = isComplete(unit.key);
      lessons[unit.key] = {
        unlocked: openChapter || (chapterUnlocked && prevComplete),
        complete,
      };
      if (!unit.blocking) continue;
      total += 1;
      if (complete) done += 1;
      prevComplete = prevComplete && complete;
    }

    const complete = done === total;
    chapters[chapter.key] = { unlocked: chapterUnlocked, complete, done, total };
    prevChapterComplete = openChapter || complete;
  }

  return { chapters, lessons };
}

export function isLessonUnlocked(locks, key) {
  return locks?.lessons?.[key]?.unlocked ?? false;
}
