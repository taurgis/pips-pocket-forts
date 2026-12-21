// SPDX-License-Identifier: MIT
/**
 * @file Pure logic for fort emotes: a tiny rate limiter that decides which
 * icon bubbles may be on screen. Max 2 at once, each lives 1.5 s, a short gap
 * between new ones and a per-fort cooldown so busy moments stay calm. A ★
 * (capture) may evict a ♥ (tier-up) when full. No DOM.
 */
export const MAX_EMOTES = 2;
const EMOTE_SECONDS = 1.5;
const MIN_GAP = 0.3;
const FORT_COOLDOWN = 2.5;

/**
 * @param {{onShow: (slot: number, id: string, kind: string) => void, onHide: (slot: number) => void}} hooks
 * @param {{max?: number, life?: number, minGap?: number, cooldown?: number}} [options]
 */
export function createEmoteLimiter(hooks, options = {}) {
  const max = options.max ?? MAX_EMOTES;
  const life = options.life ?? EMOTE_SECONDS;
  const minGap = options.minGap ?? MIN_GAP;
  const cooldown = options.cooldown ?? FORT_COOLDOWN;
  const slots = Array.from({ length: max }, () => ({ id: null, kind: '', until: 0 }));
  const lastForFort = new Map();
  let lastShow = -Infinity;

  function free(slot) {
    hooks.onHide(slot);
    slots[slot].id = null;
  }
  return {
    slots,
    /**
     * Ask to show an emote. Returns the slot used, or -1 when rate-limited.
     * @param {string} id fort id
     * @param {'star'|'heart'} kind
     * @param {number} now seconds on a monotonic clock
     */
    request(id, kind, now) {
      if (now - lastShow < minGap) return -1;
      if (now - (lastForFort.get(id) ?? -Infinity) < cooldown) return -1;
      let slot = slots.findIndex((item) => item.id === null);
      if (slot < 0 && kind === 'star') {
        slot = slots.findIndex((item) => item.kind === 'heart');
        if (slot >= 0) free(slot);
      }
      if (slot < 0) return -1;
      slots[slot].id = id;
      slots[slot].kind = kind;
      slots[slot].until = now + life;
      lastShow = now;
      lastForFort.set(id, now);
      hooks.onShow(slot, id, kind);
      return slot;
    },
    /** Retire expired emotes. */
    tick(now) {
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].id !== null && now >= slots[i].until) free(i);
      }
    },
    clear() {
      for (let i = 0; i < slots.length; i++) if (slots[i].id !== null) free(i);
      lastForFort.clear();
      lastShow = -Infinity;
    },
    get active() { return slots.reduce((n, item) => n + (item.id === null ? 0 : 1), 0); },
  };
}
