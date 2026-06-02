# LR-VDCF Web Viewer

Browser-based viewer for **LR-VDCF** Gaussian splat assets (`scene.ply` + shared `basis.json` MLP).

Loads the **transmission-format PLY** directly — no SH bake, no expanded SH3 working set.

## Features

- **LR-VDCF mode** — [@mkkellogg/gaussian-splats-3d](https://github.com/mkkellogg/GaussianSplats3D) with `sphericalHarmonicsDegree: 0` (SH0 / `f_dc` baseline, same idea as the [Kellogg demo](https://projects.markkellogg.org/threejs/demo_gaussian_splats_3d.php?sh=0))
- **Optional LR-VDCF MLP highlights** — toggle adds view-dependent color from a shared basis network (LUT + WebGPU)
- **Standard 3DGS SH upload** (Option C) — single `point_cloud.ply` with `f_rest_*`; Kellogg evaluates view-dependent SH in the splat shader (no `basis.json`, MLP disabled)
- Parses LR-VDCF PLY (`f_dc_*`, `alpha_*`, geometry) for MLP coefficients
- FPS / color timing overlay + **init timing** (PLY parse, splat load, camera, total) in the HUD
- Full vertical orbit range (COLMAP `cameraUp = [0,-1,0]`)
- Built-in demo scenes + local upload (`scene.ply` + `basis.json`)

> The legacy custom WebGL2 renderer in `js/splat-renderer.js` is no longer used by the app (kept for reference only).

## Requirements

- Chrome 113+ or Edge (WebGPU recommended for MLP mode)
- Static HTTP server or GitHub Pages

## Quick start (local)

```bash
# Export demo assets from a trained checkpoint (once)
python scripts/export_web_assets.py \
  --model_dir /path/to/scene/checkpoint \
  --out_dir assets/playroom --scene_name playroom

# Serve
python -m http.server 8080
# Open http://localhost:8080
```

Default view is **SH0 only** (MLP off). Enable **LR-VDCF MLP highlights** in the viewer sidebar to compare view-dependent effects.

## Two-page flow

1. **`index.html`** — pick a demo or upload files, then **Open viewer**
2. **`viewer.html`** — full-screen splat view (one scene per page load)

Switching scenes via **← Choose another scene** avoids WebGL black screen from re-initializing the renderer on the same page.

## PLY formats

| Format | Fields | Viewer mode |
|--------|--------|-------------|
| LR-VDCF | `f_dc_*`, `alpha_*`, geometry | SH0 + optional MLP (`basis.json` required) |
| Standard 3DGS | `f_dc_*`, `f_rest_*` (≥45 for SH3), geometry | Kellogg SH1–3 (upload only, no basis) |

Standard SH3 PLY files are typically much larger and use more GPU memory than the compact LR-VDCF transmission PLY.

## Asset format (LR-VDCF demos)

| File | Description |
|------|-------------|
| `scene.ply` | LR-VDCF binary PLY |
| `basis.json` | Exported MLP weights (`scripts/export_web_assets.py`) |
| `direction_lut.bin` | Precomputed direction LUT (**strongly recommended** for fast MLP load) |
| `manifest.json` | Scene metadata + byte sizes |
| `default_view.json` | Optional test camera |

Export from checkpoint:

```bash
python scripts/export_web_assets.py \
  --model_dir <model_dir> \
  --iteration 30000 \
  --out_dir assets/<scene> \
  --scene_name <scene>
```

For LUT export, point `--training_src` (or `TRAINING_SRC`) at the training codebase that defines `ViewBasisNetwork`.

## GitHub Pages

Push to `main`; Pages serves from repository root (`index.html`).

`sharedMemoryForWorkers` is disabled so sorting works without COOP/COEP headers.

See `docs/ANON_DEPLOY.md` for anonymous rebuttal deployment checklist.

## License

MIT — demo viewer code only. Bundled scene assets are for academic review.
