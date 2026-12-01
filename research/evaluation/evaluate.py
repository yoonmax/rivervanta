"""Evaluate a trained CardNet.

1. Held-out synthetic test split (Python/OpenCV renderer).
2. Cross-renderer set: crops produced by the *TypeScript* pipeline (software rasteriser,
   simulated camera, real detector boxes) exported by `pnpm --filter @rivervanta/vision export:crops`.
   This measures generalisation to the exact inputs the browser classifier receives.

Usage: uv run python evaluation/evaluate.py --run cardnet_v1
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import torch

from rivervanta_research.cards import CLASSES, RANKS, SUITS, class_index
from rivervanta_research.model import CardNet, to_tensor
from rivervanta_research.paths import GENERATED, RUNS


@torch.no_grad()
def predict(model: CardNet, images: np.ndarray) -> np.ndarray:
    probs = []
    for i in range(0, len(images), 512):
        probs.append(torch.softmax(model(to_tensor(images[i : i + 512])), 1).numpy())
    return np.concatenate(probs) if probs else np.zeros((0, 52))


def ece(probs: np.ndarray, labels: np.ndarray, bins: int = 10) -> float:
    conf = probs.max(1)
    correct = probs.argmax(1) == labels
    edges = np.linspace(0, 1, bins + 1)
    total = 0.0
    for lo, hi in zip(edges[:-1], edges[1:], strict=True):
        m = (conf > lo) & (conf <= hi)
        if m.any():
            total += m.mean() * abs(correct[m].mean() - conf[m].mean())
    return float(total)


def summarize(probs: np.ndarray, labels: np.ndarray, threshold: float = 0.5) -> dict:
    pred = probs.argmax(1)
    conf = probs.max(1)
    accept = conf >= threshold
    rank_acc = float((pred // 4 == labels // 4).mean())
    suit_acc = float((pred % 4 == labels % 4).mean())
    confusions: dict[str, int] = {}
    for p, t in zip(pred, labels, strict=True):
        if p != t:
            k = f"{CLASSES[t]}→{CLASSES[p]}"
            confusions[k] = confusions.get(k, 0) + 1
    return {
        "samples": int(len(labels)),
        "top1": float((pred == labels).mean()) if len(labels) else None,
        "rank_accuracy": rank_acc,
        "suit_accuracy": suit_acc,
        "ece": ece(probs, labels),
        "threshold": threshold,
        "coverage_at_threshold": float(accept.mean()),
        "accuracy_when_accepted": float((pred[accept] == labels[accept]).mean())
        if accept.any()
        else None,
        "top_confusions": dict(sorted(confusions.items(), key=lambda kv: -kv[1])[:8]),
    }


def load_ts_crops(root: Path) -> tuple[np.ndarray, np.ndarray, list[str]] | None:
    manifest = root / "labels.json"
    if not manifest.exists():
        return None
    items = json.loads(manifest.read_text())
    images, labels, conds = [], [], []
    for it in items:
        img = cv2.imread(str(root / it["file"]), cv2.IMREAD_COLOR)
        images.append(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        labels.append(class_index(it["card"]))
        conds.append(it["condition"])
    return np.stack(images), np.array(labels), conds


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="cardnet_v1")
    ap.add_argument("--data", default="cards_v1")
    args = ap.parse_args()
    model = CardNet()
    model.load_state_dict(torch.load(RUNS / args.run / "model.pt", map_location="cpu"))
    model.eval()
    d = np.load(GENERATED / f"{args.data}.npz")
    test = d["splits"] == "test"
    report: dict = {
        "synthetic_test": summarize(
            predict(model, d["images"][test]), d["labels"][test].astype(int)
        )
    }
    ts = load_ts_crops(GENERATED / "ts_crops")
    if ts:
        images, labels, conds = ts
        probs = predict(model, images)
        report["typescript_pipeline_crops"] = summarize(probs, labels)
        report["typescript_pipeline_crops"]["by_condition"] = {
            c: summarize(probs[np.array(conds) == c], labels[np.array(conds) == c])
            for c in sorted(set(conds))
        }
    else:
        report["typescript_pipeline_crops"] = None
    (RUNS / args.run / "evaluation.json").write_text(json.dumps(report, indent=2))
    print(
        json.dumps(
            {
                k: (
                    {kk: vv for kk, vv in v.items() if kk != "by_condition"}
                    if isinstance(v, dict)
                    else v
                )
                for k, v in report.items()
            },
            indent=2,
        )
    )
    _ = (RANKS, SUITS)


if __name__ == "__main__":
    main()
