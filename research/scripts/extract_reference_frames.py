"""Extract frames from *authorized local* reference recordings for offline evaluation.

Frames are written to datasets/generated/reference_frames/<sequence>/ (gitignored) together
with a manifest recording the sequence id of every frame, so any later labelled subset can
be split by sequence (whole recordings stay in one split).

Never commit or redistribute the output: it contains third-party imagery.

Usage: uv run python scripts/extract_reference_frames.py --every 2.0
"""

from __future__ import annotations

import argparse
import json
import re

import cv2

from rivervanta_research.paths import GENERATED, REFERENCE_MEDIA

VIDEO = {".mp4", ".mov", ".webm", ".m4v"}
IMAGE = {".png", ".jpg", ".jpeg", ".webp"}


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--every", type=float, default=2.0, help="seconds between extracted frames")
    ap.add_argument("--max-side", type=int, default=1280)
    args = ap.parse_args()
    if not REFERENCE_MEDIA.exists():
        raise SystemExit(
            "reference-media/ not found — nothing to extract (this is expected in CI)."
        )
    out_root = GENERATED / "reference_frames"
    manifest = []
    for path in sorted(REFERENCE_MEDIA.iterdir()):
        ext = path.suffix.lower()
        if ext not in VIDEO | IMAGE:
            continue
        seq = slug(path.stem)
        (out_root / seq).mkdir(parents=True, exist_ok=True)
        if ext in IMAGE:
            img = cv2.imread(str(path))
            if img is None:
                continue
            frames = [(0.0, img)]
        else:
            cap = cv2.VideoCapture(str(path))
            fps = cap.get(cv2.CAP_PROP_FPS) or 30
            total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            frames = []
            step = max(1, int(round(args.every * fps)))
            for i in range(0, total, step):
                cap.set(cv2.CAP_PROP_POS_FRAMES, i)
                ok, img = cap.read()
                if ok:
                    frames.append((i / fps, img))
            cap.release()
        for t, img in frames:
            h, w = img.shape[:2]
            s = min(1.0, args.max_side / max(h, w))
            if s < 1:
                img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
            name = f"{seq}/{t:08.2f}.jpg"
            cv2.imwrite(str(out_root / name), img, [cv2.IMWRITE_JPEG_QUALITY, 90])
            manifest.append(
                {"sequence": seq, "file": name, "time_s": round(t, 2), "source": path.name}
            )
    (out_root / "manifest.json").write_text(json.dumps(manifest, indent=2))
    print(
        f"extracted {len(manifest)} frames from {len({m['sequence'] for m in manifest})} sequences into {out_root}"
    )


if __name__ == "__main__":
    main()
