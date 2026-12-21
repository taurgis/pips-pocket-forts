#!/usr/bin/env python3
"""Generate Pip's offline guide with local macOS voices; no network service used.

Loudness: every guide is normalized with a two-pass ffmpeg loudnorm to the
documented speech target (docs/research/audio.md §7/§8):
  integrated loudness I = -16 LUFS (tolerance +/- 1 LU),
  true peak <= -1.5 dBTP at render time (headroom under the EBU R128
  -1 dBTP permitted maximum, which also covers MP3 encode overshoot).
Each file is re-measured afterwards with the EBU R128 / BS.1770 meter
(ffmpeg ebur128=peak=true) and printed; the measured values are recorded in
docs/reference/audio-metrics.json. Stdlib only.
"""
from pathlib import Path
import json
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "audio"
OUT.mkdir(parents=True, exist_ok=True)

TARGET_I = -16.0    # LUFS — documented speech target
TARGET_TP = -1.5    # dBTP ceiling at render time (R128 max is -1 dBTP)
TARGET_LRA = 11.0   # loudnorm range for speech
TOLERANCE_LU = 1.0  # documented tolerance around TARGET_I

GUIDES = {
    "nl": ("Ellen", "Hoi, ik ben Pip! Sleep van een blauw fortje naar een buurfortje. Je kunt ook eerst op een fortje tikken en daarna op een oplichtende buur. Je team marcheert nu. Sleep dezelfde lijn opnieuw om te stoppen. Verover alle vijandige fortjes. Veel plezier!"),
    "fr": ("Flo (French (France))", "Salut, je suis Pip ! Glisse d’un fort bleu vers un fort voisin. Tu peux aussi toucher un fort, puis un voisin qui brille. Ton équipe avance. Trace la même ligne pour arrêter. Conquiers tous les forts ennemis. Amuse-toi bien !"),
    "de": ("Anna", "Hallo, ich bin Pip! Ziehe von einem blauen Fort zu einem benachbarten Fort. Du kannst auch zuerst auf ein Fort und dann auf einen leuchtenden Nachbarn tippen. Dein Team marschiert. Ziehe dieselbe Linie noch einmal, um zu stoppen. Erobere alle feindlichen Forts. Viel Spaß!"),
    "en": ("Samantha", "Hi, I’m Pip! Drag from a blue fort to a neighboring fort. You can also tap one fort, then tap a glowing neighbor. Your crew is marching. Draw the same line again to stop. Capture every enemy fort. Have fun!"),
}


def measure_loudnorm(source: Path) -> dict:
    """First loudnorm pass: measure the source, return its JSON block."""
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(source),
         "-af", f"loudnorm=I={TARGET_I}:TP={TARGET_TP}:LRA={TARGET_LRA}:print_format=json",
         "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )
    match = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", result.stderr, re.S)
    if not match:
        raise RuntimeError(f"could not parse loudnorm measurement for {source}")
    return json.loads(match.group(0))


def ebur128(path: Path) -> dict:
    """Measure integrated loudness / LRA / true peak with the EBU R128 meter.

    Note: ffmpeg's summary labels the true-peak line "dBFS"; with peak=true the
    value is the BS.1770 true-peak measurement (dBTP).
    """
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path),
         "-filter_complex", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )
    summary = result.stderr.split("Summary:")[-1]

    def grab(label: str):
        match = re.search(rf"^\s*{label}:\s+(-?[\d.]+)", summary, re.M)
        return float(match.group(1)) if match else None

    return {
        "integrated_lufs": grab("I"),
        "lra_lu": grab("LRA"),
        "true_peak_dbtp": grab("Peak"),
    }


for locale, (voice, text) in GUIDES.items():
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "guide.aiff"
        target = OUT / f"guide-{locale}.mp3"
        subprocess.run(["say", "-v", voice, "-r", "165", "-o", str(source), text], check=True)
        measured = measure_loudnorm(source)
        af = (
            f"loudnorm=I={TARGET_I}:TP={TARGET_TP}:LRA={TARGET_LRA}"
            f":measured_I={measured['input_i']}:measured_TP={measured['input_tp']}"
            f":measured_LRA={measured['input_lra']}:measured_thresh={measured['input_thresh']}"
            f":offset={measured['target_offset']}:linear=true"
        )
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(source), "-af", af,
             "-codec:a", "libmp3lame", "-b:a", "48k", "-ar", "22050", "-ac", "1", str(target)],
            check=True,
        )
        stats = ebur128(target)
        in_target = (
            stats["integrated_lufs"] is not None
            and abs(stats["integrated_lufs"] - TARGET_I) <= TOLERANCE_LU
            and stats["true_peak_dbtp"] is not None
            and stats["true_peak_dbtp"] <= -1.0
        )
        print(
            f"Generated {target.relative_to(ROOT)}: I={stats['integrated_lufs']} LUFS, "
            f"LRA={stats['lra_lu']} LU, TP={stats['true_peak_dbtp']} dBTP "
            f"(target {TARGET_I} +/-{TOLERANCE_LU} LU, TP <= -1 dBTP) "
            f"-> {'OK' if in_target else 'OUT OF TARGET'}"
        )
