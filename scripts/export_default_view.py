#!/usr/bin/env python3
"""Export first test camera from 3DGS cameras.json as default_view.json for web demo."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cameras_json", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--test_index", type=int, default=0, help="Index among test cameras (0 = test/00000)")
    args = ap.parse_args()

    cams = json.loads(args.cameras_json.read_text())
    if not cams:
        raise SystemExit("Empty cameras.json")

    # cameras.json order: train then test in 3DGS export; use explicit test_index into full list
    # For playroom quantised model, id 0 is first test view (DSC05572) matching render test/00000
    cam = cams[args.test_index]
    out = {
        "id": cam.get("id", args.test_index),
        "img_name": cam.get("img_name", ""),
        "width": cam["width"],
        "height": cam["height"],
        "position": cam["position"],
        "rotation": cam["rotation"],
        "fy": cam["fy"],
        "fx": cam["fx"],
        "test_index": args.test_index,
        "label": f"test/{args.test_index:05d}",
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2))
    print(f"Wrote {args.out} ({out['label']}, {out['img_name']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
