"""Fetch permissively licensed fonts (SIL OFL 1.1 / Apache-2.0) used to render synthetic
glyph training data. Fonts are downloaded from npm (@fontsource) into the gitignored
datasets/generated/fonts directory and converted from WOFF2 to TTF.

Usage: uv run --with fonttools --with brotli python scripts/fetch_fonts.py
"""

from __future__ import annotations

import io
import subprocess
import tarfile
import tempfile
from pathlib import Path

from fontTools.ttLib import TTFont

from rivervanta_research.paths import GENERATED

# (package, weights) — all SIL OFL 1.1 except Roboto/Open Sans (Apache-2.0 / OFL).
FONTS = {
    "inter": [500, 700, 800],
    "roboto": [500, 700, 900],
    "montserrat": [600, 800],
    "poppins": [600, 800],
    "nunito": [700, 900],
    "open-sans": [600, 800],
    "lato": [700, 900],
    "rubik": [500, 700],
    "barlow": [600, 800],
    "source-sans-3": [600, 800],
    "oswald": [500, 700],
    "work-sans": [600, 800],
    "dm-sans": [600, 800],
    "manrope": [600, 800],
    "raleway": [700, 800],
    "fira-sans": [600, 800],
    "noto-sans": [600, 800],
    "geist": [500, 700],
    "arimo": [600, 700],
    "noto-sans-symbols-2": [400],
}
OUT = GENERATED / "fonts"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for pkg, weights in FONTS.items():
            name = f"@fontsource/{pkg}"
            tgz = (
                subprocess.run(
                    ["npm", "pack", name, "--silent"],
                    cwd=tmp,
                    capture_output=True,
                    text=True,
                    check=True,
                )
                .stdout.strip()
                .splitlines()[-1]
            )
            with tarfile.open(Path(tmp) / tgz) as tar:
                for w in weights:
                    member = f"package/files/{pkg}-latin-{w}-normal.woff2"
                    if pkg == "noto-sans-symbols-2":
                        member = f"package/files/{pkg}-symbols-{w}-normal.woff2"
                    try:
                        data = tar.extractfile(member).read()  # type: ignore[union-attr]
                    except KeyError:
                        print("missing", member)
                        continue
                    font = TTFont(io.BytesIO(data))
                    font.flavor = None
                    font.save(OUT / f"{pkg}-{w}.ttf")
            print("ok", pkg)


if __name__ == "__main__":
    main()
