/**
 * @file A new sticker during a battle: the sticker alone, small, flies from the
 * fort where it was earned into Pip's book in a corner. No words lie over the
 * island; the result card at the end shows the new stickers again. One at a
 * time; with calm motion it only fades in on the book and out again.
 */

/** Seconds per stage: appear at the fort, fly, rest on the book, fade out. */
export const FLIGHT = Object.freeze({ lift: 0.45, fly: 0.65, rest: 1, fade: 0.3, calmRest: 1.8 });

/**
 * @param {object} deps
 * @param {HTMLElement} deps.layer overlay root of the features
 * @param {(towerId: string) => {x: number, y: number, visible: boolean}} [deps.fortScreen]
 * @param {() => boolean} deps.calmMotion
 * @param {(id: string) => string} deps.art sticker SVG markup
 * @param {(id: string) => string} deps.label what a screen reader hears
 * @param {string} deps.bookIcon
 */
export function createStickerFlight({ layer, fortScreen, calmMotion, art, label, bookIcon }) {
  const queue = [];
  let book = null;
  let flyer = null; // moves sideways
  let lift = null; // moves up and down with another easing, which bends the path
  let status = null;
  let stage = '';
  let left = 0;
  let calm = false;

  function build() {
    if (book) return true;
    if (!layer) return false;
    book = document.createElement('div');
    book.className = 'pa-badge';
    book.setAttribute('aria-hidden', 'true');
    book.innerHTML = bookIcon;
    flyer = document.createElement('div');
    flyer.className = 'pa-fly';
    flyer.setAttribute('aria-hidden', 'true');
    lift = document.createElement('div');
    lift.className = 'pa-fly-lift';
    flyer.appendChild(lift);
    status = document.createElement('div');
    status.className = 'sr-only';
    status.setAttribute('role', 'status');
    book.hidden = true;
    flyer.hidden = true;
    layer.appendChild(book);
    layer.appendChild(flyer);
    layer.appendChild(status);
    return true;
  }

  function place(x, y) {
    flyer.style.transform = `translateX(${Math.round(x)}px)`;
    lift.style.transform = `translateY(${Math.round(y)}px)`;
  }

  function bookCentre() {
    const rect = book.getBoundingClientRect();
    return [rect.left + rect.width / 2, rect.top + rect.height / 2];
  }

  function enter(name, seconds) {
    stage = name;
    left = seconds;
  }

  function start() {
    const next = queue.shift();
    if (!next || !build()) return;
    calm = calmMotion();
    book.hidden = false;
    flyer.hidden = false;
    book.className = `pa-badge${calm ? ' is-calm' : ''}`;
    flyer.className = `pa-fly${calm ? ' is-calm' : ''}`;
    lift.innerHTML = `<div class="pa-fly-art">${art(next.id)}</div>`;
    status.textContent = label(next.id);
    if (calm) {
      place(...bookCentre());
    } else {
      const spot = next.towerId && fortScreen ? fortScreen(next.towerId) : null;
      // Above the fort's number, so the count stays readable while it appears.
      if (spot?.visible) place(spot.x, spot.y - 56);
      else place(window.innerWidth / 2, window.innerHeight / 2);
    }
    void flyer.offsetWidth; // the start must be laid out before the transition
    book.classList.add('is-on');
    flyer.classList.add('is-on');
    if (calm) {
      book.classList.add('is-full');
      enter('rest', FLIGHT.calmRest);
    } else {
      enter('lift', FLIGHT.lift);
    }
  }

  function advance() {
    if (stage === 'lift') {
      flyer.classList.add('is-flying');
      place(...bookCentre());
      enter('fly', FLIGHT.fly);
    } else if (stage === 'fly') {
      book.classList.add('is-full');
      enter('rest', FLIGHT.rest);
    } else if (stage === 'rest') {
      flyer.classList.remove('is-on');
      if (!queue.length) book.classList.remove('is-on');
      else book.classList.remove('is-full');
      enter('fade', FLIGHT.fade);
    } else {
      stage = '';
      flyer.hidden = true;
      if (queue.length) start();
      else book.hidden = true;
    }
  }

  return {
    add(id, towerId = null) { queue.push({ id, towerId }); },
    update(dt) {
      if (!stage) {
        if (queue.length) start();
        return;
      }
      left -= dt;
      if (left <= 0) advance();
    },
    /** Take everything off the screen at once: the battle is over or gone. */
    clear() {
      queue.length = 0;
      stage = '';
      left = 0;
      if (!book) return;
      book.hidden = true;
      flyer.hidden = true;
      status.textContent = '';
    },
    dispose() {
      queue.length = 0;
      stage = '';
      book?.remove();
      flyer?.remove();
      status?.remove();
      book = flyer = lift = status = null;
    },
    get busy() { return Boolean(stage) || queue.length > 0; },
  };
}
