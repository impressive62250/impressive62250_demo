import { detectPlySceneKindFromBuffer, inferShDegreeFromProperties } from "./ply-loader.js?v=23";
import { putUpload } from "./scene-store.js";

const sceneSelect = document.getElementById("scene-select");
const filePly = document.getElementById("file-ply");
const fileBasis = document.getElementById("file-basis");
const fileLut = document.getElementById("file-lut");
const filePlySh3 = document.getElementById("file-ply-sh3");
const mlpDefault = document.getElementById("mlp-default");
const statusEl = document.getElementById("status");

function setStatus(msg, kind = "info") {
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.dataset.kind = kind;
}

function openViewer(query) {
  const q = new URLSearchParams(query);
  const isSh3 = q.get("source") === "sh3";
  if (isSh3) {
    q.set("mlp", "0");
  } else if (mlpDefault?.checked) {
    q.set("mlp", "1");
  } else if (!q.has("mlp")) {
    q.set("mlp", "0");
  }
  if (location.protocol === "file:") {
    setStatus("Cannot open viewer from file:// — run: python3 -m http.server 8080", "error");
    return;
  }
  window.location.href = `viewer.html?${q.toString()}`;
}

document.getElementById("open-demo")?.addEventListener("click", () => {
  const name = sceneSelect?.value;
  if (!name) {
    setStatus("Please select a demo scene first.", "error");
    return;
  }
  setStatus("Opening viewer...", "loading");
  openViewer({ demo: name });
});

document.getElementById("open-local")?.addEventListener("click", async () => {
  const plyFile = filePly?.files?.[0];
  const basisFile = fileBasis?.files?.[0];
  const lutFile = fileLut?.files?.[0];
  if (!plyFile || !basisFile) {
    setStatus("Please select both scene.ply and basis.json.", "error");
    return;
  }
  try {
    setStatus("Saving files for viewer…", "loading");
    const plyBuf = await plyFile.arrayBuffer();
    const { kind } = detectPlySceneKindFromBuffer(plyBuf);
    if (kind !== "lrvdcf") {
      throw new Error("Not LR-VDCF PLY (need alpha_*). Use Option C for standard 3DGS.");
    }
    const id = crypto.randomUUID();
    const payload = {
      kind: "lrvdcf",
      ply: plyBuf,
      basisJson: await basisFile.text(),
      fileName: plyFile.name,
    };
    if (lutFile) payload.lut = await lutFile.arrayBuffer();
    await putUpload(id, payload);
    openViewer({ source: "lrvdcf", id });
  } catch (err) {
    console.error(err);
    setStatus(err.message, "error");
  }
});

document.getElementById("open-sh3")?.addEventListener("click", async () => {
  const plyFile = filePlySh3?.files?.[0];
  if (!plyFile) {
    setStatus("Please select a standard 3DGS .ply file.", "error");
    return;
  }
  try {
    setStatus("Saving file for viewer…", "loading");
    const plyBuf = await plyFile.arrayBuffer();
    const { kind, properties } = detectPlySceneKindFromBuffer(plyBuf);
    if (kind !== "standard3dgs") {
      throw new Error("Not standard 3DGS (need f_rest_*). LR-VDCF uses Option B.");
    }
    const sh = inferShDegreeFromProperties(properties);
    setStatus(`Detected standard 3DGS (SH${sh}), saving…`, "loading");
    const id = crypto.randomUUID();
    await putUpload(id, {
      kind: "sh3",
      ply: plyBuf,
      fileName: plyFile.name,
    });
    openViewer({ source: "sh3", id });
  } catch (err) {
    console.error(err);
    setStatus(err.message, "error");
  }
});

if (location.protocol === "file:") {
  setStatus("Open via http://localhost:8080/ (file:// breaks PLY loading).", "error");
} else {
  setStatus("Pick a scene, then open the viewer.", "info");
}
