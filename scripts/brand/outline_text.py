"""Outline text from the Geist variable font (SIL OFL 1.1) into SVG path data.

Used once to produce font-independent wordmark and tagline paths for brand assets.
Usage:
  uv run --with fonttools --with brotli python scripts/brand/outline_text.py FONT.woff2 WEIGHT "text" [tracking_em]
Prints JSON: {"d": <path>, "width": <advance>, "ascent": .., "descent": ..} in font units scaled to 100 px em.
"""

import json
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

font_path, weight, text = sys.argv[1], float(sys.argv[2]), sys.argv[3]
tracking = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0
font = TTFont(font_path)
if "fvar" in font:
    font = instantiateVariableFont(font, {"wght": weight})
upm = font["head"].unitsPerEm
scale = 100.0 / upm
glyph_set = font.getGlyphSet()
cmap = font.getBestCmap()
hmtx = font["hmtx"]
ascent = font["hhea"].ascent * scale
x = 0.0
pen = SVGPathPen(glyph_set)
for ch in text:
    name = cmap.get(ord(ch))
    if name is None:
        continue
    # Flip Y (font units are y-up) and move baseline to `ascent`.
    tpen = TransformPen(pen, (scale, 0, 0, -scale, x, ascent))
    glyph_set[name].draw(tpen)
    x += hmtx[name][0] * scale + tracking * 100
print(json.dumps({"d": pen.getCommands(), "width": round(x - tracking * 100, 2), "ascent": round(ascent, 2), "descent": round(-font["hhea"].descent * scale, 2)}))
