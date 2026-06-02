/** Binary direction LUT loader (pre-exported, skips runtime MLP precompute). */

const MAGIC = 0x4c555456; // "LUTV"

export function parseDirectionLutBin(buffer) {
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  if (magic !== MAGIC) throw new Error("Invalid direction_lut.bin magic");
  const res = view.getUint32(4, true);
  const K = view.getUint32(8, true);
  const outDim = K * 3;
  const expected = 12 + res * res * outDim * 4;
  if (buffer.byteLength !== expected) {
    throw new Error(`LUT size mismatch: got ${buffer.byteLength}, expected ${expected}`);
  }
  const lut = new Float32Array(buffer, 12, res * res * outDim);
  return { lut, res, outDim };
}

/** @param {ArrayBuffer} buffer */
export function loadDirectionLUTFromBuffer(buffer) {
  const data = parseDirectionLutBin(buffer);
  console.info(`[LR-VDCF] Loaded precomputed LUT (${data.res}×${data.res}) from buffer`);
  return data;
}

export async function loadDirectionLUT(baseUrl, manifest, basisNet, res = 64) {
  const lutName = manifest?.direction_lut;
  if (lutName) {
    const url = lutName.includes("://") ? lutName : `${baseUrl}/${lutName}`;
    const resFetch = await fetch(url);
    if (resFetch.ok) {
      const buf = await resFetch.arrayBuffer();
      const data = loadDirectionLUTFromBuffer(buf);
      console.info(`[LR-VDCF] Loaded precomputed LUT (${data.res}×${data.res}) from ${lutName}`);
      return data;
    }
  }
  const { buildDirectionLUT } = await import("./direction-lut.js");
  console.info("[LR-VDCF] Building direction LUT in browser (use export for faster load)");
  return buildDirectionLUT(basisNet, res);
}
