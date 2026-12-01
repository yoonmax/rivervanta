"""Generate the synthetic glyph dataset (ranks, suit pips, other) for third-party card designs.

Groups are (class, font, seed block); splits are assigned per group to avoid leakage.
Usage: uv run python scripts/generate_glyphs.py --per-class 2400 --seed 3
"""

from __future__ import annotations

import argparse
import json
from collections import Counter

import numpy as np

from rivervanta_research.glyphs import CLASSES, OTHER, sample
from rivervanta_research.paths import GENERATED
from rivervanta_research.synth import split_of


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-class", type=int, default=2400)
    ap.add_argument("--seed", type=int, default=3)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)
    xs, ys, splits = [], [], []
    for cls in range(len(CLASSES)):
        # 'other' is diverse; '10' (index 8) has the most layout variation.
        n = args.per_class * (3 if cls == OTHER else 2 if cls == 8 else 1)
        made = 0
        while made < n:
            x = sample(cls, rng)
            if x is None:
                continue
            group = f"{CLASSES[cls]}-{made // 20}"
            xs.append((x * 255).astype(np.uint8))
            ys.append(cls)
            splits.append(split_of(group))
            made += 1
    GENERATED.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        GENERATED / "glyphs_v1.npz",
        images=np.stack(xs),
        labels=np.array(ys, np.int16),
        splits=np.array(splits),
    )
    info = {"classes": CLASSES, "samples": len(ys), "splits": dict(Counter(splits))}
    (GENERATED / "glyphs_v1.manifest.json").write_text(json.dumps(info, indent=2))
    print(json.dumps({k: v for k, v in info.items() if k != "classes"}))


if __name__ == "__main__":
    main()
