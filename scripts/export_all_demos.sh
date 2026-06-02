#!/usr/bin/env bash
# Export bundled demo scenes (set MODEL_ROOT to your quantised output tree).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODEL_ROOT="${MODEL_ROOT:?Set MODEL_ROOT to the parent of db/ and nerf360/ quantised folders}"
QUANT="${MODEL_ROOT}"
PY="${PYTHON:-python3}"

export_scene() {
  local model_dir="$1"
  local name="$2"
  echo "==> $name"
  "$PY" "$ROOT/scripts/export_web_assets.py" \
    --model_dir "$model_dir" \
    --out_dir "$ROOT/assets/$name" \
    --scene_name "$name"
  "$PY" "$ROOT/scripts/export_demo_views.py" \
    --model_dir "$model_dir" \
    --out "$ROOT/assets/$name/default_view.json"
}

export_scene "$QUANT/db/playroom" playroom
export_scene "$QUANT/nerf360/counter" counter
export_scene "$QUANT/nerf360/room" room

echo "Done. Assets under $ROOT/assets/"
