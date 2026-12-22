#!/usr/bin/env python3
"""Render the app icon SVGs in docs/reference to PNGs with local ImageMagick.

Sources: app-icon.svg (rounded, any-purpose), app-icon-maskable.svg (full-bleed,
subject inside the 80% safe zone) and app-icon-apple.svg (full-bleed, opaque;
iOS applies its own rounded mask). No network assets are used.
"""
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
MAGICK = shutil.which("magick") or shutil.which("convert")
if not MAGICK:
    raise SystemExit("ImageMagick is required: install magick or convert")

REF = ROOT / "docs" / "reference"
standard = REF / "app-icon.svg"
maskable = REF / "app-icon-maskable.svg"
apple = REF / "app-icon-apple.svg"


def render(source, size, target, opaque=False):
    # -density keeps the SVG crisp before resizing.
    cmd = [MAGICK, "-background", "none", "-density", "384", str(source), "-resize", f"{size}x{size}"]
    if opaque:
        cmd += ["-background", "#173f45", "-alpha", "remove", "-alpha", "off"]
    subprocess.run(cmd + ["-depth", "8", str(target)], check=True)
    print(f"Generated {target.relative_to(ROOT)}")


shutil.copyfile(standard, ROOT / "public" / "favicon.svg")
for source, prefix in [(standard, "icon"), (maskable, "icon-maskable")]:
    for size in (192, 512):
        render(source, size, OUT / f"{prefix}-{size}.png")
render(apple, 180, OUT / "apple-touch-icon.png", opaque=True)

# iOS launch images, upright and on the side, so the Home Screen app does not flash white.
# (css width, css height, pixel ratio) per device class.
SPLASH = [
    (320, 568, 2), (375, 667, 2), (414, 736, 3), (375, 812, 3), (414, 896, 2),
    (402, 874, 3), (420, 912, 3), (440, 956, 3), (744, 1133, 2), (834, 1210, 2), (1032, 1376, 2),
    (414, 896, 3), (390, 844, 3), (428, 926, 3), (393, 852, 3), (430, 932, 3),
    (768, 1024, 2), (810, 1080, 2), (834, 1112, 2), (820, 1180, 2), (834, 1194, 2),
    (1024, 1366, 2),
]
SPLASH_DIR = ROOT / "public" / "splash"
SPLASH_DIR.mkdir(parents=True, exist_ok=True)
for (w, h, ratio), landscape in [(size, side) for size in SPLASH for side in (False, True)]:
    pw, ph = (h * ratio, w * ratio) if landscape else (w * ratio, h * ratio)
    logo = round(min(pw, ph) * 0.46)
    target = SPLASH_DIR / f"splash-{pw}x{ph}.png"
    subprocess.run([
        MAGICK, "-size", f"{pw}x{ph}", "xc:#173f45",
        "(", str(OUT / "icon-maskable-512.png"), "-resize", f"{logo}x{logo}", ")",
        "-gravity", "center", "-geometry", "+0-4%", "-composite",
        "-alpha", "off", "-depth", "8", "-strip", str(target),
    ], check=True)
print(f"Generated {2 * len(SPLASH)} splash images in public/splash")
