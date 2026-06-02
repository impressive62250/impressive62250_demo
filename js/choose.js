import { detectPlySceneKindFromBuffer, inferShDegreeFromProperties } from "./ply-loader.js?v=22";
import { stashTransfer } from "./file-transfer.js?v=22";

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
    setStatus("Preparing files...", "loading");
    const plyBuf = await plyFile.arrayBuffer();
    const { kind } = detectPlySceneKindFromBuffer(plyBuf);
    if (kind !== "lrvdcf") {
      throw new Error("Not LR-VDCF PLY (need alpha_*). Use Option C for standard 3DGS.");
    }
    const id = crypto.randomUUID();
    const plyUrl = URL.createObjectURL(plyFile);
    const basisUrl = URL.createObjectURL(basisFile);
    const lutUrl = lutFile ? URL.createObjectURL(lutFile) : undefined;
    stashTransfer(id, {
      kind: "lrvdcf",
      plyUrl,
      basisUrl,
      lutUrl,
      fileName: plyFile.name,
    });
    openViewer({ source: "lrvdcf", id, xfer: "1" });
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
    setStatus("Preparing file...", "loading");
    const plyBuf = await plyFile.arrayBuffer();
    const { kind, properties } = detectPlySceneKindFromBuffer(plyBuf);
    if (kind !== "standard3dgs") {
      throw new Error("Not standard 3DGS (need f_rest_*). LR-VDCF uses Option B.");
    }
    const sh = inferShDegreeFromProperties(properties);
    setStatus(`Detected standard 3DGS (SH${sh}), preparing…`, "loading");
    const id = crypto.randomUUID();
    const plyUrl = URL.createObjectURL(plyFile);
    stashTransfer(id, { kind: "sh3", plyUrl, fileName: plyFile.name });
    openViewer({ source: "sh3", id, xfer: "1" });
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
