"""CPU latency of the exported ONNX classifier with ONNX Runtime (Python reference).

Usage: uv run python evaluation/benchmark_onnx.py --run cardnet_v1
Browser latency is measured separately (Diagnostics › Benchmark, `pnpm bench:vision`).
"""

from __future__ import annotations

import argparse
import json
import platform
import time

import numpy as np
import onnxruntime as ort

from rivervanta_research.paths import RUNS


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="cardnet_v1")
    ap.add_argument("--iters", type=int, default=200)
    args = ap.parse_args()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    sess = ort.InferenceSession(
        str(RUNS / args.run / "card-classifier-v1.onnx"), opts, providers=["CPUExecutionProvider"]
    )
    out = {
        "runtime": f"onnxruntime {ort.__version__}",
        "threads": 1,
        "platform": platform.platform(),
        "results": {},
    }
    for batch in (1, 8, 16):
        x = np.random.default_rng(0).standard_normal((batch, 3, 64, 48)).astype(np.float32)
        for _ in range(10):
            sess.run(None, {"input": x})
        times = []
        for _ in range(args.iters):
            t = time.perf_counter()
            sess.run(None, {"input": x})
            times.append((time.perf_counter() - t) * 1000)
        out["results"][f"batch_{batch}"] = {
            "mean_ms": float(np.mean(times)),
            "p50_ms": float(np.median(times)),
            "p95_ms": float(np.percentile(times, 95)),
        }
    (RUNS / args.run / "onnx_benchmark.json").write_text(json.dumps(out, indent=2))
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
