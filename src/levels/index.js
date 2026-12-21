// Full campaign barrel: eagerly assembles all 200 levels (ids 1..200) for tests,
// verification tools, and offline analysis. Runtime startup callers should import
// from ./catalog.js instead so chapters 3..10 stay lazy until requested.
import { ORIGINAL_LEVELS, difficultyFor } from './catalog.js';
import { EXTRA_LEVELS } from './generated-levels.js';
import { MASTER_LEVELS } from './master-levels.js';

export {
  CHAPTER_SIZE,
  CHAPTER_COUNT,
  DIFFICULTY_MAX,
  FAMILIES,
  AI_STYLES,
  OPENING_ENEMY_MARGIN,
  chapterOf,
  variantOf,
  difficultyFor,
} from './catalog.js';
export { EXTRA_LEVELS } from './generated-levels.js';
export { MASTER_LEVELS } from './master-levels.js';

// The single shipped campaign: original ids 1..40, extra ids 41..120,
// and master strategic ids 121..200 (200 levels across 10 chapters).
export const LEVELS = [
  ...ORIGINAL_LEVELS,
  ...EXTRA_LEVELS.map((level) => ({
    ...level,
    difficulty: difficultyFor(level.chapter, level.variant),
  })),
  ...MASTER_LEVELS.map((level) => ({
    ...level,
    difficulty: difficultyFor(level.chapter, level.variant),
  })),
];

/** All levels in one chapter (1..10), in id order. */
export function levelsOfChapter(chapter) {
  return LEVELS.filter((level) => level.chapter === chapter);
}
