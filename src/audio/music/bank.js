// The notes of the theme that is playing, as AudioBuffers. It builds them one at
// a time, in small steps, when the engine is asked to; until an instrument is
// complete the engine plays the live voice of voices.js, so nothing ever waits.
// One buffer serves the four semitones around its pitch (never shifted by more
// than two, which Safari's plain resampling would make dull).

import { noteJob } from 'pips-engine/audio/music/instruments.js';
import { songRanges } from './song.js';

/** Semitones between two built notes. */
const SPACING = 4;
/** How long one call of `work` may take, in ms: well inside a frame. */
const SLICE_MS = 5;

/** The instrument that plays each live voice of a theme. */
export const INSTRUMENT_OF = Object.freeze({
  kalimba: 'kalimba', marimba: 'marimba', bell: 'celesta', pluck: 'pizz', flute: 'flute',
  bass: 'bass', pad: 'pad', shaker: 'brush', tick: 'wood',
  // A theme with a song names the instrument itself.
  celesta: 'celesta', felt: 'felt', pizz: 'pizz', clarinet: 'clarinet', organ: 'organ', brush: 'brush', wood: 'wood',
});
/** Where three leads would take more than 6 MB, this one stays a live voice. */
const LIVE_LEAD = Object.freeze({ beach: 'flute', forest: 'flute', night: 'flute' });
/** Instruments with a soft take for the accompaniment and a hard one for the tune. */
const TWO_TAKES = new Set(['kalimba', 'marimba']);
/** Instruments without a pitch: one buffer does it all. */
const UNPITCHED = new Set(['brush', 'wood']);
/** The lowest and highest note the composer gives each part (tests keep this true). */
const RANGE = Object.freeze({ lead: [57, 88], arp: [55, 86], bell: [72, 90], bass: [36, 59], pad: [48, 72] });

const baseOf = (instrument, midi) => (UNPITCHED.has(instrument) ? 60 : Math.round(midi / SPACING) * SPACING);
const groupOf = (instrument, hard) => `${instrument}:${hard ? 'hard' : 'soft'}`;
/** Whether the part in `layer` gets the hard take of this instrument. */
export const isHard = (instrument, layer) => TWO_TAKES.has(instrument) && layer === 'melody';

/** Every note a theme can ask for, the most audible first. */
export function notesFor(theme) {
  const notes = new Map();
  const add = (voice, layer, [low, high]) => {
    const instrument = INSTRUMENT_OF[voice];
    const hard = isHard(instrument, layer);
    for (let midi = low; midi <= high; midi++) {
      const base = baseOf(instrument, midi);
      const group = groupOf(instrument, hard);
      notes.set(`${group}:${base}`, { instrument, base, hard, group });
    }
  };
  if (theme.song) {
    for (const [voice, layer, low, high] of songRanges(theme)) add(voice, layer, [low, high]);
    return notes;
  }
  const [lead, ...otherLeads] = theme.leads.filter((voice) => voice !== LIVE_LEAD[theme.id]);
  const [arp, ...otherArps] = theme.arps;
  add(lead, 'melody', RANGE.lead);
  add('bass', 'bass', RANGE.bass);
  add(arp, 'arp', RANGE.arp);
  add('pad', 'pad', RANGE.pad);
  for (const voice of otherLeads) add(voice, 'melody', RANGE.lead);
  for (const voice of otherArps) add(voice, 'arp', RANGE.arp);
  add('bell', 'bell', RANGE.bell);
  add('shaker', 'shaker', [60, 60]);
  add('tick', 'tick', [60, 60]);
  // The tension layer of a battle, which lies in the theme's own key: a low
  // heartbeat on the chord roots and a held chord an octave above them.
  const base = 48 + (theme.tonic % 12);
  add('marimba', 'tension', [base, base + 11]);
  add('pad', 'tension', [base + 12, base + 29]);
  return notes;
}

/**
 * The notes of the theme that plays and of the one before are kept, so that the
 * way back from the victory tune or the menu needs no building again.
 *
 * @param ctx AudioContext / OfflineAudioContext
 * @param {{ now?: () => number }} [env] a clock in ms that measures the work
 */
export function createBank(ctx, { now = () => globalThis.performance.now() } = {}) {
  const buffers = new Map(); // key -> { buffer, loop }
  const missing = new Map(); // group -> notes still to build
  let queue = [];
  let current = null; // { key, note, job }
  let last = new Map(); // the notes of the theme asked for before

  function store(key, note, job) {
    const buffer = ctx.createBuffer(1, job.data.length, job.sampleRate);
    buffer.getChannelData(0).set(job.data);
    buffers.set(key, { buffer, loop: job.loop });
    missing.set(note.group, missing.get(note.group) - 1);
  }

  const bank = {
    /** Keep what `theme` and the one before need, drop the rest, and line up what is not built yet. */
    use(theme) {
      const wanted = notesFor(theme);
      for (const key of buffers.keys()) if (!wanted.has(key) && !last.has(key)) buffers.delete(key);
      last = wanted;
      if (current && !wanted.has(current.key)) current = null;
      missing.clear();
      queue = [];
      for (const [key, note] of wanted) {
        const have = buffers.has(key);
        missing.set(note.group, (missing.get(note.group) || 0) + (have ? 0 : 1));
        if (!have && current?.key !== key) queue.push([key, note]);
      }
    },
    /** Some work on one note: at most one note is finished per call. */
    work(budgetMs = SLICE_MS) {
      if (!current) {
        const next = queue.shift();
        if (!next) return;
        current = { key: next[0], note: next[1], job: noteJob(next[1].instrument, next[1].base, next[1].hard) };
      }
      const from = now();
      do {
        if (current.job.step()) {
          store(current.key, current.note, current.job);
          current = null;
          return;
        }
      } while (now() - from < budgetMs);
    },
    /** Everything at once, for tools and tests. */
    buildAll() {
      while (bank.pending) bank.work(Infinity);
    },
    get pending() {
      return Boolean(current) || queue.length > 0;
    },
    /**
     * The built note for `midi`, or null while its instrument is not complete or
     * the theme has none. `rate` is the playback rate that reaches the pitch.
     */
    get(instrument, midi, hard) {
      for (const take of [hard, !hard]) {
        const group = groupOf(instrument, take);
        if (!missing.has(group)) continue;
        if (missing.get(group) > 0) return null;
        const base = baseOf(instrument, midi);
        const found = buffers.get(`${group}:${base}`);
        if (!found) return null;
        const rate = UNPITCHED.has(instrument) ? 1 : 2 ** ((midi - base) / 12);
        return { buffer: found.buffer, loop: found.loop, rate };
      }
      return null;
    },
    /** Memory held by the built notes, in bytes (32-bit samples). */
    bytes() {
      let total = 0;
      for (const { buffer } of buffers.values()) total += buffer.length * 4;
      return total;
    },
  };
  return bank;
}
