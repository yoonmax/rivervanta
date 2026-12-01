"""OpenCV renderer for the original RiverVanta card design.

Geometry comes from packages/vision/src/spec/card-spec.json, the same specification the
browser renderer and classifier templates use, so synthetic training data matches the
cards shown by the controlled simulator.
"""

from __future__ import annotations

import json
from functools import lru_cache

import cv2
import numpy as np

from .paths import CARD_SPEC

SUPERSAMPLE = 4


@lru_cache(maxsize=1)
def spec() -> dict:
    return json.loads(CARD_SPEC.read_text())


def hex_rgb(h: str) -> tuple[int, int, int]:
    v = int(h[1:], 16)
    return (v >> 16) & 255, (v >> 8) & 255, v & 255


def _stroke(img: np.ndarray, pts: list[tuple[float, float]], width: float, color, k: float) -> None:
    w = max(1, int(round(width * k)))
    r = max(1, int(round(width * k / 2)))
    p = [(int(round(x * k)), int(round(y * k))) for x, y in pts]
    for a, b in zip(p, p[1:], strict=False):
        cv2.line(img, a, b, color, w, lineType=cv2.LINE_8)
    for q in p:  # round joins and caps
        cv2.circle(img, q, r, color, -1, lineType=cv2.LINE_8)


def _glyph(img, ch, x, y, w, h, width, color, k, rotate=None):
    for line in spec()["glyphs"][ch]:
        pts = [(x + px * w / 10, y + py * h / 16) for px, py in line]
        if rotate:
            pts = [rotate(p) for p in pts]
        _stroke(img, pts, width, color, k)


def _suit(img, suit, x, y, size, color, k, rotate=None):
    shape = spec()["suits"][suit]
    s = size / 10
    for cx, cy, r in shape["circles"]:
        c = (x + cx * s, y + cy * s)
        if rotate:
            c = rotate(c)
        cv2.circle(
            img, (int(round(c[0] * k)), int(round(c[1] * k))), int(round(r * s * k)), color, -1
        )
    for poly in shape["polygons"]:
        pts = [(x + px * s, y + py * s) for px, py in poly]
        if rotate:
            pts = [rotate(p) for p in pts]
        arr = np.array([[int(round(px * k)), int(round(py * k))] for px, py in pts], np.int32)
        cv2.fillPoly(img, [arr], color)


def render_card(code: str, scale: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    """Renders a face-up card. Returns (rgb uint8 HxWx3, alpha float32 HxW)."""
    sp = spec()
    card, layout, ink = sp["card"], sp["layout"], sp["ink"]
    rank, suit = code[0], code[1]
    k = scale * SUPERSAMPLE
    W, H = int(round(card["width"] * k)), int(round(card["height"] * k))
    img = np.zeros((H, W, 3), np.uint8)
    img[:] = hex_rgb(card["face"])
    color = hex_rgb(ink[suit])
    rb, ss, bb = layout["rankBox"], layout["smallSuitBox"], layout["bigSuitBox"]

    def corner(rotate=None):
        _glyph(
            img, rank, rb["x"], rb["y"], rb["w"], rb["h"], layout["rankStroke"], color, k, rotate
        )
        _suit(img, suit, ss["x"], ss["y"], ss["w"], color, k, rotate)

    corner()
    _suit(img, suit, bb["x"], bb["y"], bb["w"], color, k)
    if layout["mirrorBottom"]:
        cx, cy = card["width"] / 2, card["height"] / 2
        corner(lambda p: (2 * cx - p[0], 2 * cy - p[1]))

    alpha = np.zeros((H, W), np.uint8)
    r = int(round(card["radius"] * k))
    cv2.rectangle(alpha, (r, 0), (W - r - 1, H - 1), 255, -1)
    cv2.rectangle(alpha, (0, r), (W - 1, H - r - 1), 255, -1)
    for cx, cy in [(r, r), (W - r - 1, r), (r, H - r - 1), (W - r - 1, H - r - 1)]:
        cv2.circle(alpha, (cx, cy), r, 255, -1)
    w, h = max(1, round(card["width"] * scale)), max(1, round(card["height"] * scale))
    rgb = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
    a = cv2.resize(alpha, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    return rgb, a
