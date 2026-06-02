/**
 * Wrapper around @mkkellogg/gaussian-splats-3d (SH0 baseline + per-frame color override for LR-VDCF MLP).
 */

import * as GaussianSplats3D from "@mkkellogg/gaussian-splats-3d";

const { SceneFormat, PlyLoader } = GaussianSplats3D;

/** Kellogg infers format from URL suffix; blob: URLs need an explicit format. */
function inferSceneFormatFromUrl(url) {
  if (typeof url !== "string") return SceneFormat.Ply;
  const path = url.split("?")[0].toLowerCase();
  if (path.endsWith(".ply")) return SceneFormat.Ply;
  if (path.endsWith(".splat")) return SceneFormat.Splat;
  if (path.endsWith(".ksplat")) return SceneFormat.KSplat;
  if (path.endsWith(".spz")) return SceneFormat.Spz;
  if (path.startsWith("blob:")) return SceneFormat.Ply;
  return null;
}

export class GaussianViewer {
  constructor(rootElement) {
    this.rootElement = rootElement;
    this.viewer = null;
    this.splatCount = 0;
    this._opacityBytes = null;
    this.sphericalHarmonicsDegree = 0;
  }

  async init({ sphericalHarmonicsDegree = 0 } = {}) {
    if (this.viewer) await this.dispose();

    this.sphericalHarmonicsDegree = sphericalHarmonicsDegree;
    this.viewer = new GaussianSplats3D.Viewer({
      rootElement: this.rootElement,
      selfDrivenMode: false,
      useBuiltInControls: true,
      sharedMemoryForWorkers: false,
      gpuAcceleratedSort: false,
      enableSIMDInSort: true,
      integerBasedSort: false,
      dynamicScene: true,
      sphericalHarmonicsDegree,
      // Keep PLY vertex order so per-splat MLP colors align with splatDataTextures indices.
      optimizeSplatData: false,
      // COLMAP / 3DGS scenes (same as Kellogg demo cu=0,-1,0).
      cameraUp: [0, -1, 0],
      antialiased: false,
      focalAdjustment: 1.2,
      renderMode: GaussianSplats3D.RenderMode.Always,
      sceneRevealMode: GaussianSplats3D.SceneRevealMode.Instant,
      logLevel: GaussianSplats3D.LogLevel.None,
    });

    return this.viewer;
  }

  async loadSplatScene(plyUrl, options = {}) {
    if (!this.viewer) await this.init();
    const loadOptions = {
      splatAlphaRemovalThreshold: 1,
      showLoadingUI: false,
      progressiveLoad: false,
      ...options,
    };
    if (loadOptions.format == null) {
      const inferred = inferSceneFormatFromUrl(plyUrl);
      if (inferred != null) loadOptions.format = inferred;
    }
    await this.viewer.addSplatScene(plyUrl, loadOptions);
    this.splatCount = this.viewer.splatMesh?.getSplatCount?.() ?? 0;
    if (options.expectedCount != null && this.splatCount !== options.expectedCount) {
      console.warn(
        `[LR-VDCF] Splat count mismatch: PLY ${options.expectedCount} vs viewer ${this.splatCount} — MLP colors may be wrong`,
      );
    }
    return this.splatCount;
  }

  /**
   * Load PLY from memory (local upload / IndexedDB). Avoids fetch(blob:) which fails on file:// pages.
   */
  async loadSplatSceneFromBuffer(arrayBuffer, options = {}) {
    if (!this.viewer) {
      await this.init({
        sphericalHarmonicsDegree:
          options.sphericalHarmonicsDegree ?? this.sphericalHarmonicsDegree,
      });
    }
    const alphaThresh = options.splatAlphaRemovalThreshold ?? 1;
    const shDeg = options.sphericalHarmonicsDegree ?? this.sphericalHarmonicsDegree;
    const splatBuffer = await PlyLoader.loadFromFileData(
      arrayBuffer,
      alphaThresh,
      0,
      options.optimizeSplatData ?? false,
      shDeg,
    );
    await this.viewer.addSplatBuffers(
      [splatBuffer],
      [{ splatAlphaRemovalThreshold: alphaThresh }],
      true,
      false,
      false,
      false,
      true,
    );
    this.splatCount = this.viewer.splatMesh?.getSplatCount?.() ?? 0;
    if (options.expectedCount != null && this.splatCount !== options.expectedCount) {
      console.warn(
        `[LR-VDCF] Splat count mismatch: expected ${options.expectedCount} vs ${this.splatCount}`,
      );
    }
    return this.splatCount;
  }

  getCameraPosition() {
    const cam = this.viewer?.camera;
    if (!cam) return [0, 0, 0];
    return [cam.position.x, cam.position.y, cam.position.z];
  }

  getControlsTarget() {
    const t = this.viewer?.controls?.target;
    if (!t) return [0, 0, 0];
    return [t.x, t.y, t.z];
  }

  /** Cache per-splat opacity (0–255) from LR-VDCF data for color uploads. */
  setOpacitySource(opacities) {
    const n = opacities.length;
    this._opacityBytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      this._opacityBytes[i] = Math.min(255, Math.max(0, Math.round(opacities[i] * 255)));
    }
  }

  /**
   * Write RGB (float 0–1) into Kellogg center/color GPU textures.
   * @param {Float32Array} rgbFloat length count*3
   */
  setSplatColors(rgbFloat) {
    const mesh = this.viewer?.splatMesh;
    if (!mesh?.splatDataTextures?.baseData?.colors) return false;

    const n = Math.min(this.splatCount, Math.floor(rgbFloat.length / 3));
    if (!n) return false;

    const colors = mesh.splatDataTextures.baseData.colors;
    const opa = this._opacityBytes;

    for (let i = 0; i < n; i++) {
      const j = i * 4;
      const k = i * 3;
      colors[j] = Math.min(255, Math.max(0, Math.round(rgbFloat[k] * 255)));
      colors[j + 1] = Math.min(255, Math.max(0, Math.round(rgbFloat[k + 1] * 255)));
      colors[j + 2] = Math.min(255, Math.max(0, Math.round(rgbFloat[k + 2] * 255)));
      colors[j + 3] = opa ? opa[i] : 255;
    }

    mesh.updateDataTexturesFromBaseData(0, n - 1);
    return true;
  }

  updateRender() {
    if (!this.viewer || this.viewer.isDisposingOrDisposed()) return;
    this.viewer.update();
    this.viewer.render();
  }

  async dispose() {
    if (!this.viewer) return;
    const v = this.viewer;
    this.viewer = null;
    this.splatCount = 0;
    this._opacityBytes = null;
    try {
      if (!v.isDisposingOrDisposed?.()) {
        await v.dispose();
      }
    } catch (err) {
      console.warn("GaussianViewer dispose:", err);
    }
    if (this.rootElement) {
      this.rootElement.replaceChildren();
    }
  }
}
