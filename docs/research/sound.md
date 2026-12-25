# Better sound from the same engine

Written on 2026-12-25. The game plays its music itself, without recordings, and that stays so. The tunes are unchanged; what changed is how they sound. It was first made in Pip's Sunfair, where the owner listened to it and found it better. **Nobody has listened to it in this game yet; everything below is read or measured.**

## What was done, and why
| Change | Source | Cost while playing |
| --- | --- | --- |
| **A body round every string.** A string's overtones pass the resonances of a violin, a small bass or a piano's board, which stay put while the pitch moves. So no two notes have the same colour (`partials.js`) | The idea of commuted synthesis: put the body in the note once, beforehand ([Smith, CCRMA](https://ccrma.stanford.edu/~jos/cs/)) | None: it is in the built note |
| **Two-stage decay** for plucked strings: a quick part and one that stays behind | Known from the piano: [coupled strings](https://ccrma.stanford.edu/~jos/CoupledStrings/Coupled_Piano_Strings.html), Smith, CCRMA | None |
| **Softer is also duller.** The tune, the lines, the chords and the bells pass one of three lowpasses, 3.4 to 8.6 kHz, by how hard a note is played, moved a little by chance, so a repeated note seldom sounds the same twice | [Round robin](https://www.musicradar.com/tuition/tech/what-is-round-robin-sampling-617087) does this with takes in turn | Three filters for each seat, shared. One for each note was tried first and cost far more |
| **Playing rules:** louder towards tense chords and tense notes, a breath of at most 75 ms before a leap and between equal notes, long notes lean a little (`express.js`) | [Friberg, Bresin and Sundberg 2006](https://www.ac-psych.org/en/download-pdf/volume/2/issue/2/id/17), KTH; listeners liked small amounts better than an even performance | None |
| **Wandering timing:** each layer drifts a few thousandths of a second round the beat instead of jumping by chance for each note | [Hennig and others 2011](https://doi.org/10.1371/journal.pone.0026457) | None |
| **A wide pad from one buffer:** the same loop left and right, a sixth of a wave apart, so that one speaker loses nothing | Our own; `tests/audio-express.test.js` | One source more for each note of the pad |
| **The room** is half alike in both ears, a little softer, and gets no bass | Finished tracks of this kind of music: ours was much wetter and wider | One filter |
| **Mix:** -4 dB at 250 Hz, +5 dB under 120 Hz, open to 12 kHz, seats nearer to the middle, a darker and softer shaker | The same tracks | One filter |

The figures of the mix come from Pip's Sunfair, where they were set beside finished tracks. They were not measured again against the tracks behind this game's tunes.

## Loudness
The new sound came out up to 1.6 dB softer than the old one. The `level` of each theme was raised until each is as loud as before next to the effects: within 0.2 dB, now -20.9 to -17.4 LUFS (mean of four seeds, 24 s each, through the game's own mix, K-weighted and gated as in BS.1770).

The room gives back less than before, so the effects send more into it (`sfxSend` 0.1 to 0.125). Each effect and a line of Pip, rendered alone, are within 0.2 dB of before.

## What it measures here
| | Before | After |
| --- | --- | --- |
| Notes in memory, the theme that needs most (limit 6 MB) | 5.8 MB | 5.2 MB |
| The same, the start screen | 5.5 MB | 4.9 MB |
| Computing 20 s of music, desktop Chromium, mean of the themes | 1.03 s | 1.25 s (+21%) |
| The same, the busiest theme | 1.27 s | 1.59 s |
| Scheduling, six times slower: longest of 256 steps after the first | 2 ms | 3 ms |
| Left and right alike (correlation, mean of the themes) | 0.54 | 0.73 |
| All scripts, gzip | 593.7 kB | 596.7 kB |

Dull instruments (soft piano, bass, pad) are now built at 16 kHz, which is why the notes take less memory.

## Looked at and left
A room of velvet noise ([Välimäki and others 2017](https://doi.org/10.3390/app7050483)): nothing to win over the dense room there is. More takes of every note: memory, for what the three tones largely do. Soft saturation: folds high notes back without oversampling, costs too much with it.

## Not known
How it sounds in this game, to an ear: on an iPad Air 2, on a cheap Android tablet, on one small speaker. Nothing was run in Safari: this game has no browser tests in its checks.
