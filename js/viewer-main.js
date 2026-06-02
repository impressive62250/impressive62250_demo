import {
  loadLrvdcfPly,
  loadPlyPositionsOnly,
  detectPlySceneKindFromBuffer,
  inferShDegreeFromProperties,
} from "./ply-loader.js?v=21";
import { BasisNetwork } from "./basis-network.js";
import { computeColorsFromLUT } from "./direction-lut.js";
import { loadDirectionLUT, loadDirectionLUTFromBuffer } from "./lut-bin.js";
import { ColorCompute } from "./color-compute.js?v=9";
import {
  applyViewJsonToViewer,
  applyBoundsToViewer,
  applySavedKelloggView,
} from "./camera.js?v=21";
import { GaussianViewer } from "./gaussian-viewer.js?v=21";
import { getUpload, deleteUpload } from "./scene-store.js";
import { takeTransfer, revokeTransferUrls } from "./file-transfer.js?v=22";

const viewerRoot = document.getElementById("viewer-root");
const hud = document.getElementById("hud");
const statusEl = document.getElementById("status");
const mlpToggle = document.getElementById("mlp-toggle");
const sceneTitleEl = document.getElementById("scene-title");
const sceneModeEl = document.getElementById("scene-mode");

let gaussianViewer;
let colorCompute;
let basisMeta;
let sceneData;
let defaultView = null;
let savedKelloggView = null;
let sceneKind = "lrvdcf";
let shDegree = 0;
let useWebGPU = true;
let useMlp = false;
let cpuBasis;
let frameCount = 0;
let lastFpsT = performance.now();
let fps = 0;
let colorMs = 0;
let loopActive = false;
let rafId = 0;
let cpuColorCache = null;
let lutData = null;
let lastCpuColorAt = 0;
let assetBase = "";
let localPlyUrl = null;
let uploadId = null;
let initTimings = {};

function setStatus(msg, kind = "info") {
  statusEl.textContent = msg;
  statusEl.dataset.kind = kind;
}

function formatElapsed(ms) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function formatInitTimingsLine() {
  const t = initTimings;
  if (!t.total) return "";
  const parts = [];
  if (t.plyParse != null) parts.push(`PLY ${formatElapsed(t.plyParse)}`);
  if (t.basisLoad != null) parts.push(`basis ${formatElapsed(t.basisLoad)}`);
  if (t.splatScene != null) parts.push(`splat ${formatElapsed(t.splatScene)}`);
  if (t.cameraSetup != null) parts.push(`camera ${formatElapsed(t.cameraSetup)}`);
  if (t.mlpLut != null) parts.push(`MLP ${formatElapsed(t.mlpLut)}`);
  parts.push(`total ${formatElapsed(t.total)}`);
  return parts.join(" · ");
}

function resetInitTimings() {
  initTimings = {};
}

function setMlpUiVisible(visible) {
  const section = document.getElementById("mlp-section");
  if (section) section.hidden = !visible;
  if (!visible) {
    useMlp = false;
    if (mlpToggle) mlpToggle.checked = false;
  }
}

async function withProgress(label, fn) {
  const t0 = performance.now();
  setStatus(`${label}...`, "loading");
  const tick = setInterval(() => {
    setStatus(`${label}... (${formatElapsed(performance.now() - t0)})`, "loading");
  }, 400);
  try {
    return await fn();
  } finally {
    clearInterval(tick);
  }
}

function backendLabel() {
  if (sceneKind === "standard3dgs") return `SH${shDegree} (Kellogg)`;
  if (!useMlp) return "SH0 only";
  if (useWebGPU && colorCompute?.ready) return "WebGPU LUT";
  if (lutData) return "CPU LUT";
  return "pending";
}

function sceneModeLabel() {
  return sceneKind === "standard3dgs"
    ? `Standard 3DGS SH${shDegree}`
    : "LR-VDCF SH0 + optional MLP";
}

function refreshSceneModeLabel() {
  if (sceneModeEl) sceneModeEl.textContent = sceneModeLabel();
}

function updateHud(extra = {}) {
  const count = sceneData?.count ?? gaussianViewer?.splatCount ?? 0;
  const initLine = formatInitTimingsLine();
  hud.innerHTML = `
    <div><strong>LR-VDCF Web Viewer</strong> — ${sceneModeLabel()}</div>
    <div>Gaussians: ${count.toLocaleString()} | MLP: ${sceneKind === "lrvdcf" && useMlp ? "on" : "off"} | Asset: ${extra.totalMb ?? "?"} MB</div>
    <div>FPS: ${fps.toFixed(1)} | Color: ${colorMs.toFixed(1)} ms | Backend: ${backendLabel()}</div>
    ${initLine ? `<div>Init: ${initLine}</div>` : ""}
    <div class="hint">Left drag: orbit · Right drag: pan · Scroll: zoom</div>
  `;
}

function getCamPos() {
  return gaussianViewer?.getCameraPosition() ?? [0, 0, 0];
}

function refreshCpuColors(camPos) {
  if (!lutData || !cpuColorCache) return;
  const t0 = performance.now();
  computeColorsFromLUT(sceneData, lutData, camPos[0], camPos[1], camPos[2], cpuColorCache);
  colorMs = performance.now() - t0;
  lastCpuColorAt = performance.now();
}

function uploadMlpColors() {
  if (sceneKind !== "lrvdcf" || !useMlp || !gaussianViewer || !cpuColorCache) return;
  gaussianViewer.setSplatColors(cpuColorCache);
}

function restoreSh0Colors() {
  if (sceneKind !== "lrvdcf" || !sceneData || !gaussianViewer) return;
  gaussianViewer.setSplatColors(sceneData.baseColors);
}

async function teardownViewer() {
  loopActive = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  if (colorCompute) {
    colorCompute.ready = false;
    colorCompute = null;
  }
  if (gaussianViewer) {
    await gaussianViewer.dispose();
    gaussianViewer = null;
  }
  if (localPlyUrl) {
    URL.revokeObjectURL(localPlyUrl);
    localPlyUrl = null;
  }
}

async function ensureMlpPipeline(preloadedLutBuffer = null) {
  if (sceneKind !== "lrvdcf" || !useMlp || !sceneData || !cpuBasis) return;
  if (lutData) return;

  if (preloadedLutBuffer) {
    lutData = loadDirectionLUTFromBuffer(preloadedLutBuffer);
    refreshCpuColors(getCamPos());
    uploadMlpColors();
  }

  const t0 = performance.now();
  if (!lutData) {
    lutData = await loadDirectionLUT(assetBase, currentManifest, cpuBasis, 64);
    refreshCpuColors(getCamPos());
    uploadMlpColors();
  }

  if (useWebGPU && !colorCompute) {
    try {
      colorCompute = new ColorCompute();
      await colorCompute.init(basisMeta, lutData);
      colorCompute.createSceneBuffers(sceneData);
      colorCompute.onColorsReady((gpuColors) => {
        let sum = 0;
        for (let i = 0; i < Math.min(300, gpuColors.length); i++) sum += gpuColors[i];
        if (sum > 1e-4 && useMlp) {
          cpuColorCache.set(gpuColors);
          uploadMlpColors();
        }
      });
      colorCompute.kickUpdate(...getCamPos());
    } catch (err) {
      console.warn("WebGPU color failed:", err);
      useWebGPU = false;
      colorCompute = null;
    }
  }
  initTimings.mlpLut = performance.now() - t0;
}

let currentManifest = {};

async function initScene(data, plySource, manifest = {}, viewJson = null, mlpOpts = {}) {
  await teardownViewer();

  sceneData = data;
  lutData = null;
  useWebGPU = !!navigator.gpu;

  gaussianViewer = new GaussianViewer(viewerRoot);
  await gaussianViewer.init({ sphericalHarmonicsDegree: shDegree });

  const tSplat = performance.now();
  if (plySource?.buffer) {
    await gaussianViewer.loadSplatSceneFromBuffer(plySource.buffer, {
      expectedCount: data.count,
      sphericalHarmonicsDegree: shDegree,
    });
  } else {
    const url = plySource?.url ?? plySource;
    await gaussianViewer.loadSplatScene(url, { expectedCount: data.count });
  }
  initTimings.splatScene = performance.now() - tSplat;

  if (sceneKind === "lrvdcf") {
    gaussianViewer.setOpacitySource(data.opacities);
  }

  const viewer = gaussianViewer.viewer;
  const tCam = performance.now();
  if (viewJson) {
    savedKelloggView = applyViewJsonToViewer(viewer, viewJson, data.positions);
  } else {
    savedKelloggView = applyBoundsToViewer(viewer, data.positions);
  }
  initTimings.cameraSetup = performance.now() - tCam;

  if (sceneKind === "lrvdcf") {
    cpuBasis = new BasisNetwork(basisMeta);
    cpuColorCache = new Float32Array(data.count * 3);
    cpuColorCache.set(data.baseColors);
    if (useMlp) {
      await withProgress("Loading MLP LUT", () =>
        ensureMlpPipeline(mlpOpts.preloadedLutBuffer ?? null),
      );
    }
  } else {
    cpuBasis = null;
    cpuColorCache = null;
  }

  const totalMb = manifest.total_bytes
    ? (manifest.total_bytes / (1024 * 1024)).toFixed(1)
    : (((manifest.ply_bytes || 0) + (manifest.basis_bytes || 0)) / (1024 * 1024)).toFixed(1);

  frameCount = 0;
  lastFpsT = performance.now();
  refreshSceneModeLabel();
  updateHud({ totalMb });
  loopActive = true;
  rafId = requestAnimationFrame(loop);
}

async function initStandard3dgsScene(plyBuffer, positions, properties, manifest = {}) {
  await teardownViewer();

  sceneKind = "standard3dgs";
  shDegree = inferShDegreeFromProperties(properties);
  sceneData = { count: positions.length / 3, positions };
  defaultView = null;
  savedKelloggView = null;
  lutData = null;
  useMlp = false;
  setMlpUiVisible(false);
  basisMeta = null;
  cpuBasis = null;
  cpuColorCache = null;

  gaussianViewer = new GaussianViewer(viewerRoot);
  await gaussianViewer.init({ sphericalHarmonicsDegree: shDegree });

  const tSplat = performance.now();
  await gaussianViewer.loadSplatSceneFromBuffer(plyBuffer, {
    sphericalHarmonicsDegree: shDegree,
  });
  initTimings.splatScene = performance.now() - tSplat;

  const viewer = gaussianViewer.viewer;
  const tCam = performance.now();
  savedKelloggView = applyBoundsToViewer(viewer, positions);
  initTimings.cameraSetup = performance.now() - tCam;

  frameCount = 0;
  lastFpsT = performance.now();
  const totalMb = manifest.ply_bytes
    ? (manifest.ply_bytes / (1024 * 1024)).toFixed(1)
    : "?";
  refreshSceneModeLabel();
  updateHud({ totalMb });
  loopActive = true;
  rafId = requestAnimationFrame(loop);
}

async function loadSceneFromUrls(plyUrl, basisUrl, manifest, viewUrl = null) {
  resetInitTimings();
  const loadT0 = performance.now();
  sceneKind = "lrvdcf";
  shDegree = 0;
  setMlpUiVisible(true);
  assetBase = plyUrl.slice(0, plyUrl.lastIndexOf("/"));
  currentManifest = manifest;

  const tPly = performance.now();
  const plyData = await withProgress("Loading PLY", () => loadLrvdcfPly(plyUrl));
  initTimings.plyParse = performance.now() - tPly;

  const tBasis = performance.now();
  const basisJson = await withProgress("Loading basis", async () => {
    const res = await fetch(basisUrl);
    if (!res.ok) throw new Error(`Basis fetch failed: ${res.status}`);
    return res.json();
  });
  initTimings.basisLoad = performance.now() - tBasis;

  let viewJson = null;
  if (viewUrl) {
    const viewRes = await fetch(viewUrl);
    if (viewRes.ok) viewJson = await viewRes.json();
  }

  basisMeta = basisJson;
  defaultView = viewJson;
  await initScene(plyData, plyUrl, manifest, viewJson);
  initTimings.total = performance.now() - loadT0;
  console.info("[LR-VDCF] init timings", initTimings);

  const label = viewJson?.label || viewJson?.img_name || "";
  setStatus(
    `Ready — ${plyData.count.toLocaleString()} Gaussians${label ? ` (${label})` : ""} — ${formatInitTimingsLine()}`,
    "ok",
  );
}

async function loadBuiltinScene(name) {
  const base = `assets/${name}`;
  const manifestRes = await fetch(`${base}/manifest.json`);
  const manifest = manifestRes.ok ? await manifestRes.json() : {};
  if (sceneTitleEl) sceneTitleEl.textContent = name;
  await loadSceneFromUrls(
    `${base}/${manifest.ply || "scene.ply"}`,
    `${base}/${manifest.basis || "basis.json"}`,
    manifest,
    `${base}/default_view.json`,
  );
}

function tickMlpColors() {
  if (sceneKind !== "lrvdcf" || !useMlp || !lutData) return;
  const camPos = getCamPos();
  if (useWebGPU && colorCompute?.ready && !colorCompute.isDeviceLost()) {
    colorCompute.kickUpdate(camPos[0], camPos[1], camPos[2]);
  } else if (performance.now() - lastCpuColorAt > 250) {
    refreshCpuColors(camPos);
    uploadMlpColors();
  }
}

function loop() {
  if (!loopActive || !gaussianViewer?.viewer) return;
  tickMlpColors();
  gaussianViewer.updateRender();
  frameCount++;
  const now = performance.now();
  if (now - lastFpsT >= 500) {
    fps = (frameCount * 1000) / (now - lastFpsT);
    frameCount = 0;
    lastFpsT = now;
    updateHud();
  }
  rafId = requestAnimationFrame(loop);
}

async function loadFromSessionTransfer(id, kind) {
  resetInitTimings();
  const loadT0 = performance.now();
  const meta = takeTransfer(id);
  if (!meta) {
    throw new Error("Upload session expired — go back and select the files again.");
  }

  try {
    const plyRes = await fetch(meta.plyUrl);
    if (!plyRes.ok) throw new Error(`PLY read failed: ${plyRes.status}`);
    const plyBuf = await plyRes.arrayBuffer();

    if (kind === "lrvdcf") {
      sceneKind = "lrvdcf";
      shDegree = 0;
      setMlpUiVisible(true);
      if (sceneTitleEl) sceneTitleEl.textContent = meta.fileName || "Local LR-VDCF";

      const tPly = performance.now();
      const basisRes = await fetch(meta.basisUrl);
      if (!basisRes.ok) throw new Error(`Basis read failed: ${basisRes.status}`);
      basisMeta = await basisRes.json();
      const plyData = await loadLrvdcfPly(plyBuf);
      initTimings.plyParse = performance.now() - tPly;
      initTimings.basisLoad = initTimings.plyParse;

      let lutBuffer = null;
      if (meta.lutUrl) {
        const lutRes = await fetch(meta.lutUrl);
        if (lutRes.ok) lutBuffer = await lutRes.arrayBuffer();
      }

      currentManifest = {
        total_bytes: plyBuf.byteLength + JSON.stringify(basisMeta).length,
        ...(lutBuffer ? { direction_lut: "upload" } : {}),
      };
      assetBase = "";
      defaultView = null;

      await initScene(plyData, { buffer: plyBuf }, currentManifest, null, {
        preloadedLutBuffer: lutBuffer,
      });
    } else {
      setMlpUiVisible(false);
      useMlp = false;
      if (sceneTitleEl) {
        sceneTitleEl.textContent = meta.fileName || "Standard 3DGS (SH)";
      }
      const { properties } = detectPlySceneKindFromBuffer(plyBuf);
      const tPly = performance.now();
      const { positions } = await loadPlyPositionsOnly(plyBuf);
      initTimings.plyParse = performance.now() - tPly;
      currentManifest = { ply_bytes: plyBuf.byteLength };
      await initStandard3dgsScene(plyBuf, positions, properties, currentManifest);
    }

    initTimings.total = performance.now() - loadT0;
    setStatus(`Ready — ${formatInitTimingsLine()}`, "ok");
  } finally {
    revokeTransferUrls(meta);
  }
}

async function loadFromIndexedUpload(id, kind) {
  resetInitTimings();
  const loadT0 = performance.now();
  uploadId = id;
  const stored = await getUpload(id);
  if (!stored) throw new Error("Upload expired — go back and select the scene again.");

  if (kind === "lrvdcf") {
    sceneKind = "lrvdcf";
    shDegree = 0;
    setMlpUiVisible(true);
    if (sceneTitleEl) sceneTitleEl.textContent = stored.fileName || "Local LR-VDCF";

    const tPly = performance.now();
    basisMeta = JSON.parse(stored.basisJson);
    const plyData = await loadLrvdcfPly(stored.ply);
    initTimings.plyParse = performance.now() - tPly;
    initTimings.basisLoad = 0;
    currentManifest = { total_bytes: stored.ply.byteLength + stored.basisJson.length };
    defaultView = null;
    await initScene(plyData, { buffer: stored.ply }, currentManifest, null);
  } else {
    setMlpUiVisible(false);
    useMlp = false;
    if (sceneTitleEl) {
      sceneTitleEl.textContent = stored.fileName || "Standard 3DGS (SH)";
    }
    const { properties } = detectPlySceneKindFromBuffer(stored.ply);
    const tPly = performance.now();
    const { positions } = await loadPlyPositionsOnly(stored.ply);
    initTimings.plyParse = performance.now() - tPly;
    currentManifest = { ply_bytes: stored.ply.byteLength };
    await initStandard3dgsScene(stored.ply, positions, properties, currentManifest);
  }

  initTimings.total = performance.now() - loadT0;
  await deleteUpload(id);
  uploadId = null;
  setStatus(`Ready — ${formatInitTimingsLine()}`, "ok");
}

async function bootFromQuery() {
  if (location.protocol === "file:") {
    setStatus(
      "Viewer must be served over HTTP (e.g. python3 -m http.server 8080). file:// cannot load scenes.",
      "error",
    );
    updateHud();
    return;
  }

  const params = new URLSearchParams(location.search);
  const source = params.get("source");
  const isSh3 = source === "sh3";

  if (isSh3) {
    setMlpUiVisible(false);
    useMlp = false;
  } else {
    setMlpUiVisible(true);
    useMlp = params.get("mlp") === "1";
    if (mlpToggle) mlpToggle.checked = useMlp;
  }

  const demo = params.get("demo");
  const id = params.get("id");

  try {
    if (demo) {
      await loadBuiltinScene(demo);
      return;
    }
    if (source === "lrvdcf" && id) {
      if (params.get("xfer") === "1") {
        await loadFromSessionTransfer(id, "lrvdcf");
      } else {
        await loadFromIndexedUpload(id, "lrvdcf");
      }
      return;
    }
    if (source === "sh3" && id) {
      if (params.get("xfer") === "1") {
        await loadFromSessionTransfer(id, "sh3");
      } else {
        await loadFromIndexedUpload(id, "sh3");
      }
      return;
    }
    setStatus("No scene specified.", "error");
    updateHud();
  } catch (err) {
    console.error(err);
    loopActive = false;
    setStatus(`Load failed: ${err.message}`, "error");
    updateHud();
  }
}

if (mlpToggle) useMlp = mlpToggle.checked;
mlpToggle?.addEventListener("change", async (e) => {
  if (sceneKind !== "lrvdcf") {
    e.target.checked = false;
    return;
  }
  useMlp = e.target.checked;
  try {
    if (useMlp) {
      setStatus("Enabling MLP...", "loading");
      await ensureMlpPipeline();
      uploadMlpColors();
      setStatus("MLP on", "ok");
    } else {
      restoreSh0Colors();
      setStatus("SH0 baseline", "ok");
    }
  } catch (err) {
    useMlp = false;
    mlpToggle.checked = false;
    setStatus(`MLP failed: ${err.message}`, "error");
  }
  updateHud();
});

document.getElementById("reset-view")?.addEventListener("click", () => {
  const viewer = gaussianViewer?.viewer;
  if (!viewer || !sceneData?.positions) return;
  if (savedKelloggView) {
    applySavedKelloggView(viewer, savedKelloggView);
  } else if (defaultView) {
    savedKelloggView = applyViewJsonToViewer(viewer, defaultView, sceneData.positions);
  } else {
    savedKelloggView = applyBoundsToViewer(viewer, sceneData.positions);
  }
  if (sceneKind === "lrvdcf" && useMlp && lutData) {
    refreshCpuColors(getCamPos());
    uploadMlpColors();
  }
});

window.addEventListener("pagehide", () => {
  teardownViewer();
});

updateHud();
setStatus("Loading scene...", "loading");
bootFromQuery();
