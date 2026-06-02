#!/usr/bin/env python3
"""Export default test-view camera (test/00000) for web demo scenes."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def export_default_view(model_dir: Path, out_path: Path) -> None:
    cams_path = model_dir / "cameras.json"
    if not cams_path.exists():
        raise FileNotFoundError(cams_path)
    cams = json.loads(cams_path.read_text())
    if not cams:
        raise ValueError(f"No cameras in {cams_path}")
    view = dict(cams[0])
    view["test_index"] = 0
    view["label"] = "test/00000"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(view, indent=2))
    print(f"Exported {view.get('img_name')} -> {out_path}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model_dir", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    export_default_view(args.model_dir, args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
