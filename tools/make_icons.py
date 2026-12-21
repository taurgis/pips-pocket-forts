#!/usr/bin/env python3
"""Render the original SVG app icons with local ImageMagick (no network assets)."""
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
MAGICK = shutil.which("magick") or shutil.which("convert")
if not MAGICK:
    raise SystemExit("ImageMagick is required: install magick or convert")

standard = ROOT / "docs" / "reference" / "app-icon.svg"
maskable = ROOT / "docs" / "reference" / "app-icon-maskable.svg"
shutil.copyfile(standard, ROOT / "public" / "favicon.svg")
for source, prefix in [(standard, "icon"), (maskable, "icon-maskable")]:
    for size in (192, 512):
        target = OUT / f"{prefix}-{size}.png"
        subprocess.run([MAGICK, "-background", "none", str(source), "-resize", f"{size}x{size}", "-depth", "8", str(target)], check=True)
        print(f"Generated {target.relative_to(ROOT)}")
subprocess.run([MAGICK, "-background", "none", str(standard), "-resize", "180x180", "-depth", "8", str(OUT / "apple-touch-icon.png")], check=True)
print(f"Generated {(OUT / 'apple-touch-icon.png').relative_to(ROOT)}")
