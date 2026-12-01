"""Train CardNet on the synthetic card-crop dataset (CPU-friendly).

Usage: uv run python training/train.py --data cards_v1 --epochs 10 --run cardnet_v1
Writes runs/<run>/model.pt and runs/<run>/metrics.json. Deterministic for a given seed
(up to nondeterminism in PyTorch CPU kernels).
"""

from __future__ import annotations

import argparse
import json
import platform
import time

import numpy as np
import torch
from torch import nn

from rivervanta_research.model import CardNet, parameter_count, to_tensor
from rivervanta_research.paths import GENERATED, RUNS


def batches(n: int, size: int, rng: np.random.Generator | None):
    idx = rng.permutation(n) if rng is not None else np.arange(n)
    for i in range(0, n, size):
        yield idx[i : i + size]


@torch.no_grad()
def evaluate(model: nn.Module, images: np.ndarray, labels: np.ndarray) -> tuple[float, float]:
    model.eval()
    correct, loss_sum = 0, 0.0
    crit = nn.CrossEntropyLoss(reduction="sum")
    for b in batches(len(labels), 512, None):
        x = to_tensor(images[b])
        y = torch.from_numpy(labels[b].astype(np.int64))
        out = model(x)
        loss_sum += crit(out, y).item()
        correct += (out.argmax(1) == y).sum().item()
    return correct / len(labels), loss_sum / len(labels)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="cards_v1")
    ap.add_argument("--run", default="cardnet_v1")
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--batch", type=int, default=128)
    ap.add_argument("--lr", type=float, default=3e-3)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    d = np.load(GENERATED / f"{args.data}.npz")
    images, labels, splits = d["images"], d["labels"], d["splits"]
    tr, va = splits == "train", splits == "val"
    xtr, ytr = images[tr], labels[tr]
    xva, yva = images[va], labels[va]
    model = CardNet()
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    steps = args.epochs * ((len(ytr) + args.batch - 1) // args.batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(
        opt, max_lr=args.lr, total_steps=steps, pct_start=0.15
    )
    crit = nn.CrossEntropyLoss(label_smoothing=0.05)
    history = []
    best = (-1.0, None)
    t0 = time.time()
    for epoch in range(args.epochs):
        model.train()
        run_loss, seen = 0.0, 0
        for b in batches(len(ytr), args.batch, rng):
            x = to_tensor(xtr[b])
            # Random horizontal shift of a few pixels keeps the model robust to box offsets.
            if rng.random() < 0.5:
                x = torch.roll(
                    x, shifts=(int(rng.integers(-2, 3)), int(rng.integers(-2, 3))), dims=(2, 3)
                )
            y = torch.from_numpy(ytr[b].astype(np.int64))
            opt.zero_grad(set_to_none=True)
            loss = crit(model(x), y)
            loss.backward()
            opt.step()
            sched.step()
            run_loss += loss.item() * len(b)
            seen += len(b)
        acc, vloss = evaluate(model, xva, yva)
        history.append(
            {
                "epoch": epoch + 1,
                "train_loss": run_loss / seen,
                "val_loss": vloss,
                "val_acc": acc,
                "elapsed_s": round(time.time() - t0, 1),
            }
        )
        print(json.dumps(history[-1]), flush=True)
        if acc > best[0]:
            best = (acc, {k: v.clone() for k, v in model.state_dict().items()})
    out = RUNS / args.run
    out.mkdir(parents=True, exist_ok=True)
    model.load_state_dict(best[1])
    torch.save(model.state_dict(), out / "model.pt")
    metrics = {
        "run": args.run,
        "data": args.data,
        "epochs": args.epochs,
        "batch": args.batch,
        "lr": args.lr,
        "seed": args.seed,
        "parameters": parameter_count(model),
        "train_samples": int(tr.sum()),
        "val_samples": int(va.sum()),
        "best_val_acc": best[0],
        "history": history,
        "train_seconds": round(time.time() - t0, 1),
        "hardware": {
            "platform": platform.platform(),
            "processor": platform.processor(),
            "torch": torch.__version__,
            "threads": torch.get_num_threads(),
            "device": "cpu",
        },
    }
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"best val acc {best[0]:.4f}; saved {out / 'model.pt'}")


if __name__ == "__main__":
    main()
