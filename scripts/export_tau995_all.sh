#!/usr/bin/env bash
# Export demo scenes from a quantised output tree (db/, nerf360/, tandt/ subdirs).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCENE_ROOT="${SCENE_ROOT:?Set SCENE_ROOT to quantised scenes root (contains db/, nerf360/, tandt/)}"
PY="${PYTHON:-python3}"

export_scene() {
  local model_dir="$1"
  local name="$2"
  echo "==> $name ($model_dir)"
  "$PY" "$ROOT/scripts/export_web_assets.py" \
    --model_dir "$model_dir" \
    --out_dir "$ROOT/assets/$name" \
    --scene_name "$name"
  if [[ -f "$model_dir/cameras.json" ]]; then
    "$PY" "$ROOT/scripts/export_demo_views.py" \
      --model_dir "$model_dir" \
      --out "$ROOT/assets/$name/default_view.json"
  else
    echo "  (skip default_view: no cameras.json)"
  fi
}

# Deep Blending
export_scene "$SCENE_ROOT/db/playroom" playroom
export_scene "$SCENE_ROOT/db/drjohnson" drjohnson

# Mip-NeRF 360
for s in bicycle bonsai counter flowers garden kitchen room stump treehill; do
  export_scene "$SCENE_ROOT/nerf360/$s" "$s"
done

# Tanks & Temples
export_scene "$SCENE_ROOT/tandt/train" train
export_scene "$SCENE_ROOT/tandt/truck" truck

echo "Done. 13 scenes under $ROOT/assets/ (see manifest.json per scene)"
