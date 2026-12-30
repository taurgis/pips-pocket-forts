/**
 * @file Two tabs, one save: how what this tab changed is laid on top of what another tab stored.
 * The rule and most of its parts are the engine's; what a field of Pocket Forts needs stands here.
 */

import { createMerge, mergeCounts, mergeNumbers } from 'pips-engine/app/merge.js';
import { mergeLog } from 'pips-engine/platform/play-log.js';

/** Stars: a rating that changed here stands, unless the other tab's is higher. */
function higher(base, ours, theirs) {
  const merged = { ...theirs };
  for (const [id, value] of Object.entries(ours)) {
    if (value !== base[id]) merged[id] = Math.max(value, theirs[id] || 0);
  }
  return merged;
}

/** Sticker counts: what was earned here since `base` is added to theirs. */
function added(base, ours, theirs) {
  const merged = { ...theirs };
  for (const [id, count] of Object.entries(ours)) {
    const here = count - (base[id] || 0);
    if (here > 0) merged[id] = Math.min(9999, (theirs[id] || 0) + here);
  }
  return merged;
}

/**
 * `base`: the save as this tab last read or wrote it; `ours`: as it is here; `theirs`: as it is stored now.
 * A field this tab did not change is theirs, so progress erased in another tab stays erased.
 */
export const mergeSave = createMerge({
  counts: 'islands',
  fields: {
    unlocked: (base, ours, theirs) => (ours > base ? Math.max(ours, theirs) : theirs),
    beaten: mergeNumbers,
    stars: higher,
    medals: mergeCounts,
    stickers: added,
    volumes: mergeCounts,
    parental: mergeCounts,
    playLog: mergeLog,
  },
});
