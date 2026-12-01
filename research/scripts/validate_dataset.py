"""Dataset validation: shapes, label range, class balance, exact-duplicate and group leakage checks.

Usage: uv run python scripts/validate_dataset.py [--name cards_v1]
Exits non-zero on any failed check.
"""

from __future__ import annotations

import argparse
import hashlib
import sys
from collections import Counter, defaultdict

import numpy as np

from rivervanta_research.paths import GENERATED


def validate(
    images: np.ndarray, labels: np.ndarray, splits: np.ndarray, groups: np.ndarray
) -> list[str]:
    errors: list[str] = []
    if images.ndim != 4 or images.shape[1:] != (64, 48, 3) or images.dtype != np.uint8:
        errors.append(f"unexpected image array {images.shape} {images.dtype}")
    if labels.min() < 0 or labels.max() > 51:
        errors.append("labels outside 0..51")
    if not set(np.unique(splits)) <= {"train", "val", "test"}:
        errors.append("unknown split name")
    counts = Counter(labels.tolist())
    if len(counts) != 52:
        errors.append(f"only {len(counts)} classes present")
    elif max(counts.values()) > 1.5 * min(counts.values()):
        errors.append("class imbalance above 1.5×")
    group_splits: dict[str, set[str]] = defaultdict(set)
    for g, s in zip(groups.tolist(), splits.tolist(), strict=True):
        group_splits[g].add(s)
    leaking = [g for g, s in group_splits.items() if len(s) > 1]
    if leaking:
        errors.append(f"{len(leaking)} groups appear in more than one split (leakage)")
    seen: dict[str, str] = {}
    cross_dupes = 0
    for img, s in zip(images, splits.tolist(), strict=True):
        h = hashlib.blake2b(img.tobytes(), digest_size=12).hexdigest()
        if h in seen and seen[h] != s:
            cross_dupes += 1
        seen.setdefault(h, s)
    if cross_dupes:
        errors.append(f"{cross_dupes} identical images shared across splits")
    for split in ("train", "val", "test"):
        if (splits == split).sum() == 0:
            errors.append(f"split {split} is empty")
    return errors


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="cards_v1")
    args = ap.parse_args()
    d = np.load(GENERATED / f"{args.name}.npz")
    errors = validate(d["images"], d["labels"], d["splits"], d["groups"])
    print(f"{len(d['labels'])} samples, splits {dict(Counter(d['splits'].tolist()))}")
    if errors:
        for e in errors:
            print("FAIL:", e)
        sys.exit(1)
    print("OK: dataset passed all checks")


if __name__ == "__main__":
    main()
