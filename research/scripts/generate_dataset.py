"""Generate the synthetic card-crop dataset (original RiverVanta card design only).

Usage: uv run python scripts/generate_dataset.py --groups 120 --variants 4 --seed 1
Output: datasets/generated/cards_v1.npz and cards_v1.manifest.json (gitignored).
"""

from __future__ import annotations

import argparse
import json
import time
from collections import Counter

import numpy as np

from rivervanta_research.cards import CLASSES
from rivervanta_research.paths import GENERATED
from rivervanta_research.synth import generate


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--groups", type=int, default=120, help="base renders per class")
    ap.add_argument("--variants", type=int, default=4, help="augmented variants per group")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--name", default="cards_v1")
    args = ap.parse_args()
    t0 = time.time()
    samples = generate(args.groups, args.variants, args.seed)
    GENERATED.mkdir(parents=True, exist_ok=True)
    images = np.stack([s.image for s in samples])
    labels = np.array([s.label for s in samples], np.int16)
    splits = np.array([s.split for s in samples])
    groups = np.array([s.group for s in samples])
    np.savez_compressed(
        GENERATED / f"{args.name}.npz", images=images, labels=labels, splits=splits, groups=groups
    )
    manifest = {
        "name": args.name,
        "seed": args.seed,
        "groups_per_class": args.groups,
        "variants_per_group": args.variants,
        "samples": len(samples),
        "image_shape": list(images.shape[1:]),
        "split_counts": dict(Counter(splits.tolist())),
        "group_counts": {
            k: len({g for g, s in zip(groups, splits, strict=True) if s == k})
            for k in ("train", "val", "test")
        },
        "classes": CLASSES,
        "generation_seconds": round(time.time() - t0, 1),
    }
    (GENERATED / f"{args.name}.manifest.json").write_text(json.dumps(manifest, indent=2))
    print(json.dumps({k: v for k, v in manifest.items() if k != "classes"}, indent=2))


if __name__ == "__main__":
    main()
