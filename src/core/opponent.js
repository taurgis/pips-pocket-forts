/**
 * @file Which computer opponent plays a battle, and its step.
 *
 * The opponent grows with the child. The one that looks ahead (`ai-lookahead.js`) plays from
 * island 11 against a child who is doing fine; everything else gets the gentler `adaptive-ai.js`:
 * islands 1-10 and a few early ones (`levels/early-islands.js`), "Relaxed" and the easier try, a
 * child who has just lost a few times in a row, and islands without a chapter (the menu demo
 * aside, which calls it itself).
 */
import { stepAdaptiveAI } from './adaptive-ai.js';
import { stepLookaheadAI, dropThink } from './ai-lookahead.js';

/** First campaign chapter where every island has the look-ahead opponent; earlier ones say so themselves. */
const LOOKAHEAD_CHAPTER = 3;
/** Lowest skill that gets it: "Relaxed" (20) and a struggling beginner stay below. */
const LOOKAHEAD_SKILL = 25;
/** The island of the day borrows chapters 3+ for everybody: there the child's progress decides. */
const LOOKAHEAD_DAILY_BAND = 3; // band 3 = island 41 reached

/** Does this island, against this difficulty (`getDifficulty`), get the look-ahead opponent? */
export function usesLookahead(level, difficulty) {
  if (!level || !difficulty || !(difficulty.skill >= LOOKAHEAD_SKILL)) return false;
  if (difficulty.streakAdjust < 0) return false; // two or more losses in a row: play as before
  if (level.daily) return level.daily.band >= LOOKAHEAD_DAILY_BAND;
  return level.chapter >= LOOKAHEAD_CHAPTER || level.lookahead === true;
}

/** One game step of the opponent; `ai` comes from `createAdaptiveAI`. */
export function stepOpponent(game, ai, dt, difficulty) {
  if (usesLookahead(game?.level, difficulty)) return stepLookaheadAI(game, ai, dt, difficulty);
  if (ai) dropThink(ai); // the setting changed during the battle
  return stepAdaptiveAI(game, ai, dt, difficulty);
}
