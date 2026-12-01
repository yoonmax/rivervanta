"""Export GlyphNet to the TinyCnn JSON format (BatchNorm folded) with a parity check.

Usage: uv run python export/export_tiny.py --run glyphnet_v1 --publish
Writes runs/<run>/glyphnet-v1.json and parity vectors (runs/<run>/parity.json); with
--publish copies the model to apps/web/public/models and the parity vectors to
packages/vision/test/fixtures so Vitest verifies the TypeScript engine against PyTorch.
"""

from __future__ import annotations

import argparse
import base64
import json
import shutil

import numpy as np
import torch
from torch import nn

from rivervanta_research.glyphs import CLASSES
from rivervanta_research.model import GlyphNet, parameter_count
from rivervanta_research.paths import GENERATED, REPO, RUNS, WEB_MODELS


def b64(a: np.ndarray) -> str:
    return base64.b64encode(np.ascontiguousarray(a, dtype=np.float32).tobytes()).decode()


def fold(conv: nn.Conv2d, bn: nn.BatchNorm2d) -> tuple[np.ndarray, np.ndarray]:
    w = conv.weight.detach().numpy()
    scale = (bn.weight / torch.sqrt(bn.running_var + bn.eps)).detach().numpy()
    shift = (
        (bn.bias - bn.running_mean * bn.weight / torch.sqrt(bn.running_var + bn.eps))
        .detach()
        .numpy()
    )
    return w * scale[:, None, None, None], shift


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="glyphnet_v1")
    ap.add_argument("--version", default="1.0.0")
    ap.add_argument("--publish", action="store_true")
    args = ap.parse_args()
    run = RUNS / args.run
    model = GlyphNet(len(CLASSES))
    model.load_state_dict(torch.load(run / "model.pt", map_location="cpu"))
    model.eval()
    layers = []
    for m in model.features:
        if isinstance(m, nn.Sequential):
            conv, bn = m[0], m[1]
            w, b = fold(conv, bn)
            layers.append(
                {
                    "type": "conv",
                    "in": conv.in_channels,
                    "out": conv.out_channels,
                    "relu": True,
                    "w": b64(w),
                    "b": b64(b),
                }
            )
        elif isinstance(m, nn.MaxPool2d):
            layers.append({"type": "maxpool"})
        elif isinstance(m, nn.AdaptiveAvgPool2d):
            layers.append({"type": "gap"})
    lin = model.head[2]
    layers.append(
        {
            "type": "linear",
            "in": lin.in_features,
            "out": lin.out_features,
            "w": b64(lin.weight.detach().numpy()),
            "b": b64(lin.bias.detach().numpy()),
        }
    )
    metrics = json.loads((run / "metrics.json").read_text())
    spec = {
        "name": "rivervanta-glyphnet",
        "version": args.version,
        "status": "trained-synthetic",
        "classes": CLASSES,
        "input": {"channels": 1, "size": 32, "mean": 0.5, "std": 0.5},
        "layers": layers,
        "training": {
            "parameters": parameter_count(model),
            "trainSamples": metrics["train_samples"],
            "valAccuracy": metrics["best_val_acc"],
            "testAccuracy": metrics["test_acc"],
            "testSamples": metrics["test_samples"],
            "trainSeconds": metrics["train_seconds"],
            "data": "Synthetic multi-font glyph crops (20 OFL/Apache font families), group-aware splits",
        },
        "license": "MIT (weights trained from synthetic data rendered with OFL/Apache fonts)",
    }
    out = run / "glyphnet-v1.json"
    out.write_text(json.dumps(spec))
    # Parity vectors: real test crops → PyTorch probabilities.
    d = np.load(GENERATED / "glyphs_v1.npz")
    test = np.nonzero(d["splits"] == "test")[0][::97][:24]
    x = (torch.from_numpy(d["images"][test]).float().unsqueeze(1) / 255 - 0.5) / 0.5
    with torch.no_grad():
        p = torch.softmax(model(x), 1).numpy()
    parity = {"inputs": [b64(v) for v in x.numpy()], "probs": p.round(6).tolist()}
    (run / "parity.json").write_text(json.dumps(parity))
    print(f"exported {out} ({out.stat().st_size} bytes), {parameter_count(model)} params")
    if args.publish:
        WEB_MODELS.mkdir(parents=True, exist_ok=True)
        shutil.copy(out, WEB_MODELS / "glyphnet-v1.json")
        fx = REPO / "packages" / "vision" / "test" / "fixtures"
        fx.mkdir(parents=True, exist_ok=True)
        shutil.copy(run / "parity.json", fx / "glyphnet-parity.json")
        print("published")


if __name__ == "__main__":
    main()
