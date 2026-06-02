#!/usr/bin/env python3
"""
Export LR-VDCF assets for the web viewer.

Usage:
  python scripts/export_web_assets.py \\
    --model_dir /path/to/scene/model \\
    --iteration 30000 \\
    --out_dir assets/playroom \\
    --scene_name playroom
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import struct
import sys
from pathlib import Path

import numpy as np
import torch

LUT_MAGIC = 0x4C555456  # "LUTV"
LUT_RES = 64


def _octa_decode(u: float, v: float) -> np.ndarray:
    nx = u * 2.0 - 1.0
    ny = v * 2.0 - 1.0
    nz = 1.0 - abs(nx) - abs(ny)
    if nz < 0.0:
        ox, oy = nx, ny
        nx = (1.0 - abs(oy)) * (1.0 if ox >= 0 else -1.0)
        ny = (1.0 - abs(ox)) * (1.0 if oy >= 0 else -1.0)
        nz = -nz
    vec = np.array([nx, ny, nz], dtype=np.float32)
    vec /= np.linalg.norm(vec) + 1e-8
    return vec


def _resolve_training_src(explicit: Path | None) -> Path:
    candidates: list[Path] = []
    if explicit is not None:
        candidates.append(explicit)
    env = os.environ.get("TRAINING_SRC")
    if env:
        candidates.append(Path(env))
    for root in candidates:
        if (root / "utils" / "view_basis_network.py").exists():
            return root
    raise FileNotFoundError(
        "Training source not found. Pass --training_src or set TRAINING_SRC "
        "(directory containing utils/view_basis_network.py)."
    )


def export_direction_lut_bin(
    pth_path: Path, out_path: Path, K: int, res: int = LUT_RES, training_src: Path | None = None
) -> None:
    root = _resolve_training_src(training_src)
    sys.path.insert(0, str(root))
    from utils.view_basis_network import ViewBasisNetwork  # noqa: E402

    state = torch.load(pth_path, map_location="cpu")
    hidden = int(state["network.0.weight"].shape[0])
    net = ViewBasisNetwork(K=K, hidden_dim=hidden, use_positional_encoding=True)
    net.load_state_dict(state)
    net.eval()

    out_dim = K * 3
    lut = np.zeros((res * res * out_dim,), dtype=np.float32)
    with torch.no_grad():
        for y in range(res):
            for x in range(res):
                u = (x + 0.5) / res
                v = (y + 0.5) / res
                d = torch.from_numpy(_octa_decode(u, v)).unsqueeze(0)
                basis = net(d).reshape(out_dim).cpu().numpy()
                lut[(y * res + x) * out_dim : (y * res + x + 1) * out_dim] = basis

    header = struct.pack("<III", LUT_MAGIC, res, K)
    out_path.write_bytes(header + lut.tobytes())


def export_basis_json(pth_path: Path, out_path: Path) -> dict:
    state = torch.load(pth_path, map_location="cpu")
    layers = []
    for idx in sorted({int(k.split(".")[1]) for k in state if k.startswith("network.")}):
        w = state[f"network.{idx}.weight"].cpu().numpy()
        b = state[f"network.{idx}.bias"].cpu().numpy()
        layers.append(
            {
                "weight": w.tolist(),
                "bias": b.tolist(),
                "in_features": int(w.shape[1]),
                "out_features": int(w.shape[0]),
            }
        )

    k = int(layers[-1]["out_features"] // 3)
    meta = {
        "format": "lrvdcf_basis_v1",
        "K": k,
        "hidden_dim": int(layers[0]["out_features"]),
        "use_positional_encoding": True,
        "pos_encoding_freq": 6,
        "pos_encoding_dim": 36,
        "activation": "relu",
        "output_activation": "tanh_scale_0.6",
        "layers": layers,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(meta, separators=(",", ":")))
    return meta


def write_scene_manifest(
    out_dir: Path, scene_name: str, ply_name: str, basis_name: str, meta: dict, lut_name: str | None = None
) -> None:
    ply_path = out_dir / ply_name
    basis_path = out_dir / basis_name
    lut_bytes = (out_dir / lut_name).stat().st_size if lut_name and (out_dir / lut_name).exists() else 0
    manifest = {
        "name": scene_name,
        "ply": ply_name,
        "basis": basis_name,
        "K": meta["K"],
        "ply_bytes": ply_path.stat().st_size if ply_path.exists() else 0,
        "basis_bytes": basis_path.stat().st_size if basis_path.exists() else 0,
        "total_bytes": (ply_path.stat().st_size if ply_path.exists() else 0)
        + (basis_path.stat().st_size if basis_path.exists() else 0)
        + lut_bytes,
    }
    if lut_name:
        manifest["direction_lut"] = lut_name
        manifest["direction_lut_bytes"] = lut_bytes
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model_dir", type=Path, required=True)
    ap.add_argument("--iteration", type=int, default=30000)
    ap.add_argument("--out_dir", type=Path, required=True)
    ap.add_argument("--scene_name", type=str, required=True)
    ap.add_argument("--ply_name", type=str, default="scene.ply")
    ap.add_argument("--basis_name", type=str, default="basis.json")
    ap.add_argument("--lut_name", type=str, default="direction_lut.bin")
    ap.add_argument("--skip_lut", action="store_true")
    ap.add_argument(
        "--training_src",
        type=Path,
        default=None,
        help="Repo root with utils/view_basis_network.py (LUT export only; or set TRAINING_SRC)",
    )
    args = ap.parse_args()

    iter_dir = args.model_dir / f"point_cloud/iteration_{args.iteration}"
    src_ply = iter_dir / "point_cloud.ply"
    src_basis = iter_dir / "point_cloud_basis_network.pth"
    if not src_ply.exists():
        raise FileNotFoundError(src_ply)
    if not src_basis.exists():
        raise FileNotFoundError(src_basis)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src_ply, args.out_dir / args.ply_name)
    meta = export_basis_json(src_basis, args.out_dir / args.basis_name)
    lut_name = None
    if not args.skip_lut:
        lut_path = args.out_dir / args.lut_name
        export_direction_lut_bin(src_basis, lut_path, meta["K"], training_src=args.training_src)
        lut_name = args.lut_name
        print(f"  direction LUT: {lut_path.stat().st_size / 1024:.0f} KB")
    write_scene_manifest(args.out_dir, args.scene_name, args.ply_name, args.basis_name, meta, lut_name)

    total_mb = (args.out_dir / args.ply_name).stat().st_size / (1024 * 1024)
    basis_kb = (args.out_dir / args.basis_name).stat().st_size / 1024
    print(f"Exported {args.scene_name}: PLY {total_mb:.1f} MB + basis {basis_kb:.0f} KB -> {args.out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
