// The tunes of the themes with a song: the start screen, the meadow and the snow
// islands. To correct a note, change it here; tests/audio-song.test.js says if it
// still sings.
//
// Tunes taken from music generated with Google Flow Music (AI), cleaned up with
// software and by AI. No recording is used: the game plays these notes itself.
// We claim no rights in the tunes (public/THIRD_PARTY_NOTICES.txt).
//
// Each theme has eight bars: a question of four bars that stays open on the V,
// and an answer of four bars that comes home to the I. A bar is written as
// "step:note" pairs; a bar has 16 steps. A note lasts until the next one, also
// over the bar line. "14:-" is a breath.
// `chords` are degrees of the major scale (0 = I, 4 = V), two for each bar:
// before step 8 and from step 8 on.

const PITCH = { C: 0, 'C#': 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };

const midiOf = (name) => {
  const [, pitch, octave] = /^([A-G][b#]?)(\d)$/.exec(name);
  return PITCH[pitch] + 12 * (Number(octave) + 1);
};

const STEPS = 16;

/** The written bars as notes `[step from the start, midi, length in steps]`. */
function notesOf(bars) {
  const written = bars.flatMap((bar, i) => bar.split(' ').map((token) => {
    const [step, name] = token.split(':');
    return [i * STEPS + Number(step), name === '-' ? null : midiOf(name)];
  }));
  const end = bars.length * STEPS;
  return written
    .map(([step, midi], i) => [step, midi, (written[i + 1]?.[0] ?? end) - step])
    .filter(([, midi]) => midi !== null);
}

const tune = ({ tonic, bpm, chords, bars }) => ({ tonic, bpm, beats: 4, chords, tune: notesOf(bars) });

export const TUNES = {
  menu: tune({
    tonic: 60, bpm: 92,
    chords: [[0, 0], [2, 5], [3, 3], [0, 4], [0, 0], [2, 5], [3, 3], [4, 0]],
    bars: [
      '0:C5 4:E5 6:G5 12:G5 14:C6', '0:B5 3:G5 6:E5 10:C5 12:D5 14:E5', '0:A5 3:F5 6:C5 10:D5 12:E5 14:F5', '0:G5 3:E5 6:C5 8:D5 14:-',
      '0:C5 4:E5 6:G5 12:G5 14:C6', '0:B5 3:G5 6:E5 10:C5 12:D5 14:E5', '0:A5 3:F5 6:C5 10:E5 12:F5 14:E5', '0:D5 4:E5 6:D5 8:C5 14:G4',
    ],
  }),
  meadow: tune({
    tonic: 67, bpm: 106,
    chords: [[0, 0], [4, 4], [3, 3], [0, 4], [0, 0], [4, 2], [3, 4], [0, 4]],
    bars: [
      '0:B5 3:B5 6:B5 10:B5 12:A5 14:G5', '0:A5 3:F#5 6:A5 12:G5 14:F#5', '0:G5 3:G5 6:G5 10:G5 12:F#5 14:E5', '0:D5 3:G5 6:B5 8:A5 14:-',
      '0:D5 3:G5 6:B5 8:D6 12:C6 14:B5', '0:A5 3:F#5 6:A5 8:B5 12:A5 14:F#5', '0:G5 3:E5 6:G5 8:F#5 12:A5', '0:G5 3:D5 6:G5 12:A5',
    ],
  }),
  snow: tune({
    tonic: 62, bpm: 84,
    chords: [[1, 4], [4, 0], [4, 5], [3, 4], [1, 4], [0, 0], [1, 4], [0, 0]],
    bars: [
      '0:E5 4:D5 6:E5 8:C#5', '0:C#5 4:E5 8:D5 12:F#5', '0:A5 2:B5 4:A5 8:F#5 12:A5', '0:B5 4:A5 6:G5 8:A5 14:-',
      '0:E5 4:D5 6:E5 8:C#5', '0:D5 4:F#5 8:A5 12:D6', '0:B5 4:A5 6:G5 8:E5 12:C#5', '0:D5 4:F#5 8:D5',
    ],
  }),
};
