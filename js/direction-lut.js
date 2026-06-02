/**
 * Octahedral direction LUT: MLP precomputed on a 64×64 direction grid at load.
 * Runtime: view dir → octahedral UV → bilinear LUT sample → alpha blend.
 */

function octaDecode(u, v) {
  let nx = u * 2 - 1;
  let ny = v * 2 - 1;
  let nz = 1 - Math.abs(nx) - Math.abs(ny);
  if (nz < 0) {
    const ox = nx;
    const oy = ny;
    nx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1);
    ny = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1);
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function octaEncode(x, y, z) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  const s = ax + ay + az + 1e-8;
  let nx = x / s;
  let ny = y / s;
  if (z < 0) {
    const ox = nx;
    const oy = ny;
    nx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1);
    ny = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1);
  }
  return [nx * 0.5 + 0.5, ny * 0.5 + 0.5];
}

/** Build LUT on octahedral grid (must match GPU/CPU sampling). */
export function buildDirectionLUT(basisNet, res = 64) {
  const outDim = basisNet.K * 3;
  const lut = new Float32Array(res * res * outDim);
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const u = (x + 0.5) / res;
      const v = (y + 0.5) / res;
      const [dx, dy, dz] = octaDecode(u, v);
      const basis = basisNet.forwardViewDir(dx, dy, dz);
      lut.set(basis, (y * res + x) * outDim);
    }
  }
  return { lut, res, outDim };
}

function sampleLUT(lut, res, K, dx, dy, dz) {
  const len = Math.hypot(dx, dy, dz) || 1;
  const [u, v] = octaEncode(dx / len, dy / len, dz / len);
  const maxIdx = res - 1;
  const fu = Math.min(1, Math.max(0, u)) * maxIdx;
  const fv = Math.min(1, Math.max(0, v)) * maxIdx;
  const x0 = Math.floor(fu);
  const y0 = Math.floor(fv);
  const x1 = Math.min(x0 + 1, maxIdx);
  const y1 = Math.min(y0 + 1, maxIdx);
  const tx = fu - x0;
  const ty = fv - y0;
  const stride = K * 3;
  const i00 = (y0 * res + x0) * stride;
  const i10 = (y0 * res + x1) * stride;
  const i01 = (y1 * res + x0) * stride;
  const i11 = (y1 * res + x1) * stride;

  const out = new Float32Array(K * 3);
  for (let k = 0; k < K * 3; k++) {
    const b00 = lut[i00 + k];
    const b10 = lut[i10 + k];
    const b01 = lut[i01 + k];
    const b11 = lut[i11 + k];
    out[k] = (1 - tx) * (1 - ty) * b00 + tx * (1 - ty) * b10 + (1 - tx) * ty * b01 + tx * ty * b11;
  }
  return out;
}

/** CPU LUT color — same math as WebGPU shader (view dir from xyz − camera center). */
export function computeColorsFromLUT(data, lutData, camX, camY, camZ, outColors) {
  const n = data.count;
  const K = data.K;
  const { lut, res } = lutData;
  for (let i = 0; i < n; i++) {
    const px = data.positions[i * 3];
    const py = data.positions[i * 3 + 1];
    const pz = data.positions[i * 3 + 2];
    const basis = sampleLUT(lut, res, K, px - camX, py - camY, pz - camZ);

    let r = data.baseColors[i * 3];
    let g = data.baseColors[i * 3 + 1];
    let b = data.baseColors[i * 3 + 2];
    const alphaBase = i * K;
    for (let k = 0; k < K; k++) {
      const a = data.alphas[alphaBase + k];
      r += a * basis[k * 3];
      g += a * basis[k * 3 + 1];
      b += a * basis[k * 3 + 2];
    }
    outColors[i * 3] = Math.min(1, Math.max(0, r));
    outColors[i * 3 + 1] = Math.min(1, Math.max(0, g));
    outColors[i * 3 + 2] = Math.min(1, Math.max(0, b));
  }
}
