"""Synthetic card-crop dataset generation with group-aware splits.

A *group* is one base rendering (card, scale, background, geometric warp). Photometric
augmentations and box jitter create variants of that group. Splits are assigned per group
so near-duplicate variants never straddle train/validation/test (no leakage).
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass

import albumentations as A
import cv2
import numpy as np

from .cards import CLASSES
from .render import render_card

CROP_W, CROP_H = 48, 64  # must match LEARNED_INPUT in packages/vision


def split_of(group_id: str, val: float = 0.1, test: float = 0.1) -> str:
    h = int(hashlib.sha256(group_id.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    return "test" if h < test else "val" if h < test + val else "train"


def photometric(seed: int = 0) -> A.Compose:
    return A.Compose(
        [
            A.RandomBrightnessContrast(brightness_limit=0.3, contrast_limit=0.3, p=0.8),
            A.RandomGamma(gamma_limit=(70, 140), p=0.4),
            A.HueSaturationValue(hue_shift_limit=6, sat_shift_limit=15, val_shift_limit=10, p=0.4),
            A.RGBShift(r_shift_limit=12, g_shift_limit=12, b_shift_limit=12, p=0.3),
            A.OneOf(
                [
                    A.GaussianBlur(blur_limit=(3, 5)),
                    A.MotionBlur(blur_limit=(3, 5)),
                    A.Defocus(radius=(1, 2)),
                ],
                p=0.4,
            ),
            A.GaussNoise(std_range=(0.01, 0.05), p=0.5),
            A.ImageCompression(quality_range=(45, 95), p=0.4),
            A.CoarseDropout(
                num_holes_range=(1, 2),
                hole_height_range=(0.08, 0.22),
                hole_width_range=(0.08, 0.22),
                fill=0,
                p=0.12,
            ),
        ],
        seed=seed,
    )


@dataclass
class Sample:
    image: np.ndarray  # CROP_H x CROP_W x 3 uint8
    label: int
    group: str
    split: str


def make_group(rng: np.random.Generator, label: int, gid: str) -> tuple[np.ndarray, np.ndarray]:
    """Base render: card composited on a dark background with a mild perspective warp."""
    scale = float(rng.uniform(0.28, 1.0))
    rgb, alpha = render_card(CLASSES[label], scale)
    h, w = rgb.shape[:2]
    m = int(round(0.25 * w)) + 4
    bg = np.array(rng.integers(4, 40, size=3), np.float32)
    canvas = np.empty((h + 2 * m, w + 2 * m, 3), np.float32)
    canvas[:] = bg
    region = canvas[m : m + h, m : m + w]
    region[:] = rgb.astype(np.float32) * alpha[..., None] + region * (1 - alpha[..., None])
    corners = np.float32([[m, m], [m + w, m], [m + w, m + h], [m, m + h]])
    jitter = rng.uniform(-0.035, 0.035, size=(4, 2)).astype(np.float32) * np.float32([w, h])
    M = cv2.getPerspectiveTransform(corners, corners + jitter)
    warped = cv2.warpPerspective(
        canvas, M, (canvas.shape[1], canvas.shape[0]), borderValue=bg.tolist()
    )
    box_pts = cv2.perspectiveTransform(corners[None], M)[0]
    return warped.clip(0, 255).astype(np.uint8), box_pts


def crop_variant(rng: np.random.Generator, img: np.ndarray, box_pts: np.ndarray) -> np.ndarray:
    x0, y0 = box_pts.min(0)
    x1, y1 = box_pts.max(0)
    bw, bh = x1 - x0, y1 - y0
    # Simulate detector box error (±4 % per side), mirroring connected-component bounds.
    d = rng.uniform(-0.04, 0.04, size=4)
    x0, x1 = x0 + d[0] * bw, x1 + d[1] * bw
    y0, y1 = y0 + d[2] * bh, y1 + d[3] * bh
    src = np.float32([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
    dst = np.float32([[0, 0], [CROP_W, 0], [CROP_W, CROP_H], [0, CROP_H]])
    M = cv2.getPerspectiveTransform(src, dst)
    interp = cv2.INTER_AREA if bw > CROP_W * 1.5 else cv2.INTER_LINEAR
    return cv2.warpPerspective(
        img, M, (CROP_W, CROP_H), flags=interp, borderMode=cv2.BORDER_REPLICATE
    )


def generate(groups_per_class: int, variants: int, seed: int = 0) -> list[Sample]:
    rng = np.random.default_rng(seed)
    aug = photometric(seed)
    out: list[Sample] = []
    for label in range(len(CLASSES)):
        for g in range(groups_per_class):
            gid = f"{CLASSES[label]}-{seed}-{g}"
            split = split_of(gid)
            base, box = make_group(rng, label, gid)
            for _ in range(variants):
                img = aug(image=base)["image"]
                out.append(Sample(crop_variant(rng, img, box), label, gid, split))
    return out
