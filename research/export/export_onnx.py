"""Export a trained CardNet to ONNX, verify inference parity, and publish it to the web app.

Usage: uv run python export/export_onnx.py --run cardnet_v1 [--publish]
Parity: max |logit difference| between PyTorch and ONNX Runtime on held-out test crops.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil

import numpy as np
import onnx
import onnxruntime as ort
import torch

from rivervanta_research.cards import CLASSES
from rivervanta_research.model import MEAN, STD, CardNet, parameter_count, to_tensor
from rivervanta_research.paths import GENERATED, RUNS, WEB_MODELS


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="cardnet_v1")
    ap.add_argument("--data", default="cards_v1")
    ap.add_argument("--version", default="1.0.0")
    ap.add_argument(
        "--publish", action="store_true", help="copy model + metadata to apps/web/public/models"
    )
    args = ap.parse_args()
    run = RUNS / args.run
    model = CardNet()
    model.load_state_dict(torch.load(run / "model.pt", map_location="cpu"))
    model.eval()
    onnx_path = run / "card-classifier-v1.onnx"
    dummy = torch.zeros(1, 3, 64, 48)
    torch.onnx.export(
        model,
        (dummy,),
        str(onnx_path),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )
    onnx.checker.check_model(onnx.load(str(onnx_path)))

    d = np.load(GENERATED / f"{args.data}.npz")
    test = d["splits"] == "test"
    x = to_tensor(d["images"][test][:512])
    with torch.no_grad():
        ref = model(x).numpy()
    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    got = sess.run(None, {"input": x.numpy()})[0]
    max_diff = float(np.abs(ref - got).max())
    agree = float((ref.argmax(1) == got.argmax(1)).mean())
    print(
        f"parity: max |Δlogit| = {max_diff:.2e}, argmax agreement = {agree:.4f} on {len(ref)} test crops"
    )
    if max_diff > 1e-3 or agree < 1.0:
        raise SystemExit("ONNX parity check failed")

    metrics = json.loads((run / "metrics.json").read_text())
    evaluation = (
        json.loads((run / "evaluation.json").read_text())
        if (run / "evaluation.json").exists()
        else None
    )
    data = onnx_path.read_bytes()
    meta = {
        "name": "rivervanta-cardnet",
        "version": args.version,
        "status": "trained-synthetic",
        "classes": CLASSES,
        "input": {
            "name": "input",
            "layout": "NCHW",
            "width": 48,
            "height": 64,
            "mean": list(MEAN),
            "std": list(STD),
        },
        "output": {"name": "logits", "activation": "softmax"},
        "sizeBytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "training": {
            "parameters": parameter_count(model),
            "epochs": metrics["epochs"],
            "trainSamples": metrics["train_samples"],
            "bestValAccuracy": metrics["best_val_acc"],
            "trainSeconds": metrics["train_seconds"],
            "hardware": metrics["hardware"],
            "data": "RiverVanta synthetic card crops (original design), group-aware splits",
        },
        "evaluation": evaluation,
        "parity": {
            "maxAbsLogitDiff": max_diff,
            "argmaxAgreement": agree,
            "samples": len(ref),
            "runtime": f"onnxruntime {ort.__version__} CPU",
        },
        "limitations": "Trained only on the RiverVanta synthetic card design; not validated on third-party card artwork.",
        "license": "MIT (weights trained from original synthetic data)",
    }
    (run / "card-classifier-v1.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps({k: meta[k] for k in ("sizeBytes", "sha256")}, indent=2))
    if args.publish:
        WEB_MODELS.mkdir(parents=True, exist_ok=True)
        shutil.copy(onnx_path, WEB_MODELS / onnx_path.name)
        (WEB_MODELS / "card-classifier-v1.json").write_text(json.dumps(meta, indent=2) + "\n")
        print(f"published to {WEB_MODELS}")


if __name__ == "__main__":
    main()
