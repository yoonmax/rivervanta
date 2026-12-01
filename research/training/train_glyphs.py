"""Train GlyphNet on synthetic multi-font glyph crops.

Usage: uv run python training/train_glyphs.py --epochs 12
Writes runs/glyphnet_v1/model.pt and metrics.json.
"""

from __future__ import annotations

import argparse
import json
import platform
import time

import numpy as np
import torch
from torch import nn

from rivervanta_research.glyphs import CLASSES
from rivervanta_research.model import GlyphNet, parameter_count
from rivervanta_research.paths import GENERATED, RUNS


def tensor(x: np.ndarray) -> torch.Tensor:
    return (torch.from_numpy(x).float().unsqueeze(1) / 255 - 0.5) / 0.5


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=12)
    ap.add_argument("--run", default="glyphnet_v1")
    ap.add_argument("--seed", type=int, default=11)
    args = ap.parse_args()
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    d = np.load(GENERATED / "glyphs_v1.npz")
    x, y, s = d["images"], d["labels"].astype(np.int64), d["splits"]
    tr, va, te = s == "train", s == "val", s == "test"
    model = GlyphNet(len(CLASSES))
    opt = torch.optim.AdamW(model.parameters(), lr=3e-3, weight_decay=1e-4)
    steps = args.epochs * int(np.ceil(tr.sum() / 128))
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=steps, pct_start=0.15)
    crit = nn.CrossEntropyLoss(label_smoothing=0.05)
    xtr, ytr = x[tr], y[tr]

    @torch.no_grad()
    def acc(mask: np.ndarray) -> float:
        model.eval()
        pred = torch.cat(
            [
                model(tensor(x[mask][i : i + 1024])).argmax(1)
                for i in range(0, int(mask.sum()), 1024)
            ]
        )
        return float((pred.numpy() == y[mask]).mean())

    hist, best, t0 = [], (-1.0, None), time.time()
    for ep in range(args.epochs):
        model.train()
        for b in np.array_split(rng.permutation(len(ytr)), int(np.ceil(len(ytr) / 128))):
            xb = tensor(xtr[b])
            if rng.random() < 0.5:
                xb = torch.roll(xb, (int(rng.integers(-2, 3)), int(rng.integers(-2, 3))), (2, 3))
            opt.zero_grad(set_to_none=True)
            loss = crit(model(xb), torch.from_numpy(ytr[b]))
            loss.backward()
            opt.step()
            sched.step()
        a = acc(va)
        hist.append({"epoch": ep + 1, "val_acc": a, "elapsed_s": round(time.time() - t0, 1)})
        print(json.dumps(hist[-1]), flush=True)
        if a > best[0]:
            best = (a, {k: v.clone() for k, v in model.state_dict().items()})
    model.load_state_dict(best[1])
    out = RUNS / args.run
    out.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), out / "model.pt")
    metrics = {
        "run": args.run,
        "classes": CLASSES,
        "parameters": parameter_count(model),
        "train_samples": int(tr.sum()),
        "best_val_acc": best[0],
        "test_acc": acc(te),
        "test_samples": int(te.sum()),
        "history": hist,
        "train_seconds": round(time.time() - t0, 1),
        "hardware": {
            "platform": platform.platform(),
            "torch": torch.__version__,
            "threads": torch.get_num_threads(),
        },
    }
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"val {best[0]:.4f} test {metrics['test_acc']:.4f}")


if __name__ == "__main__":
    main()
