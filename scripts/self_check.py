#!/usr/bin/env python3
"""Offline sanity checks for LR-VDCF web viewer (no browser required)."""

from __future__ import annotations

import json
import struct
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SH_C0 = 0.28209479177387814


def load_ply(path: Path):
    data = path.read_bytes()
    end = data.index(b"end_header\n") + len(b"end_header\n")
    header = data[:end].decode()
    n = int(next(l for l in header.splitlines() if l.startswith("element vertex")).split()[-1])
    props = [l.split()[2] for l in header.splitlines() if l.startswith("property float")]
    stride = len(props)
    idx = {name: i for i, name in enumerate(props)}
    body = data[end : end + n * stride * 4]
    f = struct.unpack("<" + "f" * (n * stride), body)
    return n, props, idx, f


def main() -> int:
    ply = ROOT / "assets/playroom/scene.ply"
    basis = ROOT / "assets/playroom/basis.json"
    view = ROOT / "assets/playroom/default_view.json"
    if not ply.exists():
        print("FAIL: missing playroom assets")
        return 1

    n, props, idx, f = load_ply(ply)
    stride = len(props)
    alpha_names = sorted([p for p in props if p.startswith("alpha_")], key=lambda x: int(x.split("_")[1]))
    K = len(alpha_names)

    base_sum = 0.0
    op_sum = 0.0
    for i in range(min(n, 1000)):
        for c in range(3):
            base_sum += f[i * stride + idx[f"f_dc_{c}"]] * SH_C0 + 0.5
        op_sum += 1 / (1 + pow(2.718281828, -f[i * stride + idx["opacity"]]))
    print(f"PLY gaussians: {n:,}, K={K}")
    print(f"Sample base color sum (1k): {base_sum:.1f}, opacity sum: {op_sum:.1f}")
    assert base_sum > 100, "base colors look empty"
    assert op_sum > 10, "opacities look empty"

    cam = json.loads(view.read_text())
    R = cam["rotation"]
    t = cam["position"]

    in_front = 0
    sample = max(1, n // 2000)
    for i in range(0, n, sample):
        x, y, z = f[i * stride + idx["x"]], f[i * stride + idx["y"]], f[i * stride + idx["z"]]
        vx = R[0][0] * x + R[0][1] * y + R[0][2] * z + t[0]
        vy = R[1][0] * x + R[1][1] * y + R[1][2] * z + t[1]
        vz = R[2][0] * x + R[2][1] * y + R[2][2] * z + t[2]
        if vz < 0:
            in_front += 1
    ratio = in_front / max(1, (n + sample - 1) // sample)
    print(f"Camera in-front ratio (sampled): {ratio:.1%}")
    assert ratio > 0.3, "too few gaussians in front of default camera"

    meta = json.loads(basis.read_text())
    assert meta.get("K") == K, f"basis K mismatch {meta.get('K')} vs {K}"
    print(f"Basis layers: {len(meta['layers'])}, params OK")

    # zfar check
    xs = [f[i * stride + idx["x"]] for i in range(0, n, sample)]
    ys = [f[i * stride + idx["y"]] for i in range(0, n, sample)]
    zs = [f[i * stride + idx["z"]] for i in range(0, n, sample)]
    print(f"Bounds x[{min(xs):.1f},{max(xs):.1f}] y[{min(ys):.1f},{max(ys):.1f}] z[{min(zs):.1f},{max(zs):.1f}]")
    print("OK: assets and camera sanity checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
