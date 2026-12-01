"""Synthetic glyph crops for the rank/pip classifier used on third-party card designs.

Classes: 13 ranks, 4 suit pips, and `other` (text, partial glyphs, blobs). Crops follow the
same preprocessing as the TypeScript reader (packages/vision/src/pipeline/faces.ts):
min-RGB channel → bounding box padded to a square → 32×32 → per-crop min/max normalisation
(glyph bright, background dark).
"""

from __future__ import annotations

import string
from functools import lru_cache

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .paths import GENERATED
from .render import spec

RANK_TEXT = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"]
RANK_CODES = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"]
PIPS = ["s", "h", "d", "c"]
CLASSES = [*RANK_CODES, *(f"pip_{p}" for p in PIPS), "other"]
OTHER = len(CLASSES) - 1
SIZE = 32
PIP_CHARS = {"s": "♠", "h": "♥", "d": "♦", "c": "♣"}
OTHER_TEXT = [c for c in string.ascii_letters + "$/+%.,:-#@()" if c not in "JQKAjqka"] + [
    "0",
    "1",
    "00",
    "11",
    "1.",
    ".5",
    "38",
    "65",
    "0.1",
    "BB",
    "SB",
]

FACE_COLOURS = {
    "s": [(20, 22, 28), (40, 40, 46), (12, 12, 14)],
    "h": [(220, 40, 52), (200, 30, 40), (235, 70, 80)],
    "d": [(40, 110, 230), (60, 130, 240), (30, 90, 200)],
    "c": [(40, 160, 60), (60, 180, 70), (30, 140, 50)],
}


@lru_cache(maxsize=1)
def fonts() -> tuple[list[str], str | None]:
    files = sorted(str(p) for p in (GENERATED / "fonts").glob("*.ttf"))
    sym = next((f for f in files if "symbols" in f), None)
    return [f for f in files if "symbols" not in f], sym


def _font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def _spec_pip(suit: str, size: int) -> Image.Image:
    shape = spec()["suits"][suit]
    k = size / 10
    im = Image.new("L", (size + 4, size + 4), 0)
    d = ImageDraw.Draw(im)
    for cx, cy, r in shape["circles"]:
        d.ellipse(
            [2 + (cx - r) * k, 2 + (cy - r) * k, 2 + (cx + r) * k, 2 + (cy + r) * k], fill=255
        )
    for poly in shape["polygons"]:
        d.polygon([(2 + x * k, 2 + y * k) for x, y in poly], fill=255)
    return im


def _text_mask(text: str, font_path: str, size: int, rng: np.random.Generator) -> Image.Image:
    f = _font(font_path, size)
    # Two-glyph ranks ('10') are often set tight enough that the digits touch.
    tracking = int(rng.integers(-int(size * 0.12), 2)) if len(text) > 1 else 0
    widths = [f.getbbox(ch)[2] for ch in text]
    w = sum(widths) + tracking * (len(text) - 1) + size
    im = Image.new("L", (int(w) + 8, int(size * 1.6) + 8), 0)
    d = ImageDraw.Draw(im)
    x = 4
    for ch, cw in zip(text, widths, strict=True):
        d.text((x, 4), ch, font=f, fill=255)
        x += cw + tracking
    return im


def render_mask(cls: int, rng: np.random.Generator) -> np.ndarray:
    """Binary-ish uint8 mask (255 = ink) of one glyph instance."""
    body, sym = fonts()
    size = int(rng.integers(36, 72))
    if cls < 13:
        img = _text_mask(RANK_TEXT[cls], body[int(rng.integers(len(body)))], size, rng)
        if rng.random() < 0.3:  # condensed renderings
            img = img.resize((max(4, int(img.width * rng.uniform(0.7, 0.95))), img.height))
    elif cls < 17:
        suit = PIPS[cls - 13]
        if sym and rng.random() < 0.5:
            img = _text_mask(PIP_CHARS[suit], sym, size, rng)
        else:
            img = _spec_pip(suit, size)
            if rng.random() < 0.5:  # stretch slightly: different pip proportions across decks
                img = img.resize((int(img.width * rng.uniform(0.8, 1.2)), img.height))
    else:
        r = rng.random()
        if r < 0.55:
            txt = OTHER_TEXT[int(rng.integers(len(OTHER_TEXT)))]
            img = _text_mask(txt, body[int(rng.integers(len(body)))], size, rng)
        elif r < 0.8:  # fragment of a rank glyph (occlusion / bad segmentation)
            full = np.array(
                _text_mask(
                    RANK_TEXT[int(rng.integers(13))], body[int(rng.integers(len(body)))], size, rng
                )
            )
            ys, xs = np.nonzero(full > 64)
            if len(ys) == 0:
                return render_mask(cls, rng)
            y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
            if rng.random() < 0.5:
                cut = int(y0 + (y1 - y0) * rng.uniform(0.3, 0.6))
                full[cut:] = 0 if rng.random() < 0.5 else full[cut:]
                full[:cut] = full[:cut] if full[cut:].any() else 0
            else:
                cut = int(x0 + (x1 - x0) * rng.uniform(0.3, 0.6))
                full[:, cut:] = 0
            img = Image.fromarray(full)
        else:  # blobs, bars, rings
            img = Image.new("L", (size, size), 0)
            d = ImageDraw.Draw(img)
            kind = rng.integers(3)
            if kind == 0:
                d.ellipse([4, 4, size - 4, int(size * rng.uniform(0.4, 0.95))], fill=255)
            elif kind == 1:
                d.rectangle([4, int(size * 0.4), size - 4, int(size * 0.6)], fill=255)
            else:
                d.ellipse([4, 4, size - 4, size - 4], outline=255, width=int(size * 0.12))
    a = np.array(img)
    if rng.random() < 0.4:  # rotation (tilted/fanned cards)
        ang = float(rng.uniform(-14, 14))
        h, w = a.shape
        M = cv2.getRotationMatrix2D((w / 2, h / 2), ang, 1.0)
        a = cv2.warpAffine(a, M, (w, h))
    return a


def compose(mask: np.ndarray, rng: np.random.Generator) -> tuple[np.ndarray, bool]:
    """Places the mask on a card-face colour patch with camera-like degradation.

    Returns (RGB image, dark_on_light)."""
    h, w = mask.shape
    pad = int(max(h, w) * 0.4)
    canvas_h, canvas_w = h + 2 * pad, w + 2 * pad
    polarity_dark_on_light = rng.random() < 0.25
    if polarity_dark_on_light:
        bg = np.array([rng.integers(200, 255)] * 3, np.float32) - rng.integers(0, 25, 3)
        ink = np.array(FACE_COLOURS[PIPS[int(rng.integers(4))]][0], np.float32)
    else:
        suit = PIPS[int(rng.integers(4))]
        bg = np.array(FACE_COLOURS[suit][int(rng.integers(3))], np.float32) + rng.normal(0, 12, 3)
        ink = np.array([rng.integers(215, 256)] * 3, np.float32) - rng.integers(0, 30, 3)
    img = np.empty((canvas_h, canvas_w, 3), np.float32)
    img[:] = bg
    m = np.zeros((canvas_h, canvas_w), np.float32)
    m[pad : pad + h, pad : pad + w] = mask.astype(np.float32) / 255
    img = img * (1 - m[..., None]) + ink * m[..., None]
    # Downscale to small on-screen glyph heights, then back up (resolution loss).
    target = rng.uniform(11, 36)
    scale = target / max(h, 1)
    small = cv2.resize(
        img,
        (max(4, int(canvas_w * scale)), max(4, int(canvas_h * scale))),
        interpolation=cv2.INTER_AREA,
    )
    if rng.random() < 0.35:
        small = cv2.GaussianBlur(small, (3, 3), rng.uniform(0.3, 0.9))
    small = small * rng.uniform(0.6, 1.15) + rng.uniform(-25, 25)  # exposure
    small += rng.normal(0, rng.uniform(0, 9), small.shape)
    small = np.clip(small, 0, 255).astype(np.uint8)
    if rng.random() < 0.5:
        ok, enc = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(40, 92))])
        small = cv2.imdecode(enc, cv2.IMREAD_COLOR)
    return small, polarity_dark_on_light


def preprocess(
    rgb: np.ndarray, box: tuple[int, int, int, int], dark_on_light: bool = False
) -> np.ndarray:
    """Exactly mirrors the TypeScript glyph crop: min channel, square pad 15 %, 32×32, normalise."""
    x0, y0, x1, y1 = box
    mc = rgb.min(axis=2).astype(np.float32)
    if dark_on_light:
        mc = 255 - mc
    w, h = x1 - x0, y1 - y0
    side = max(w, h) * 1.3
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    src = np.float32(
        [
            [cx - side / 2, cy - side / 2],
            [cx + side / 2, cy - side / 2],
            [cx + side / 2, cy + side / 2],
        ]
    )
    dst = np.float32([[0, 0], [SIZE, 0], [SIZE, SIZE]])
    M = cv2.getAffineTransform(src, dst)
    crop = cv2.warpAffine(
        mc, M, (SIZE, SIZE), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
    )
    lo, hi = np.percentile(crop, 3), np.percentile(crop, 97)
    return np.clip((crop - lo) / max(1.0, hi - lo), 0, 1).astype(np.float32)


def ink_box(rgb: np.ndarray, dark_on_light: bool) -> tuple[int, int, int, int] | None:
    mc = rgb.min(axis=2).astype(np.float32)
    if dark_on_light:
        mc = 255 - mc
    t = (mc.max() + np.median(mc)) / 2
    ys, xs = np.nonzero(mc > t)
    if len(ys) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def sample(cls: int, rng: np.random.Generator) -> np.ndarray | None:
    mask = render_mask(cls, rng)
    if (mask > 64).sum() < 6:
        return None
    rgb, dark = compose(mask, rng)
    box = ink_box(rgb, dark)
    if box is None:
        return None
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    j = rng.uniform(-0.12, 0.12, 4) * np.array([bw, bh, bw, bh])
    box = (
        int(round(x0 + j[0])),
        int(round(y0 + j[1])),
        int(round(x1 + j[2])),
        int(round(y1 + j[3])),
    )
    return preprocess(rgb, box, dark)
