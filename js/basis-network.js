/**
 * CPU reference implementation of ViewBasisNetwork + LR-VDCF color.
 * Used for validation; production path uses WebGPU compute.
 */

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function positionalEncoding(x, y, z, freq = 6) {
  const out = new Float32Array(freq * 6);
  let o = 0;
  for (let l = 0; l < freq; l++) {
    const f = 2 ** l * Math.PI;
    out[o++] = Math.sin(f * x);
    out[o++] = Math.cos(f * x);
    out[o++] = Math.sin(f * y);
    out[o++] = Math.cos(f * y);
    out[o++] = Math.sin(f * z);
    out[o++] = Math.cos(f * z);
  }
  return out;
}

function linear(input, weight, bias) {
  const outFeatures = weight.length;
  const inFeatures = weight[0].length;
  const out = new Float32Array(outFeatures);
  for (let o = 0; o < outFeatures; o++) {
    let s = bias[o];
    const row = weight[o];
    for (let i = 0; i < inFeatures; i++) s += row[i] * input[i];
    out[o] = s;
  }
  return out;
}

function relu(v) {
  for (let i = 0; i < v.length; i++) if (v[i] < 0) v[i] = 0;
  return v;
}

export class BasisNetwork {
  constructor(meta) {
    this.K = meta.K;
    this.freq = meta.pos_encoding_freq;
    this.layers = meta.layers;
  }

  static async load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch basis: ${res.status}`);
    const meta = await res.json();
    return new BasisNetwork(meta);
  }

  forwardViewDir(x, y, z) {
    const [nx, ny, nz] = normalize3(x, y, z);
    let h = positionalEncoding(nx, ny, nz, this.freq);
    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li];
      h = linear(h, layer.weight, layer.bias);
      if (li < this.layers.length - 1) h = relu(h);
    }
    const basis = new Float32Array(this.K * 3);
    for (let k = 0; k < this.K * 3; k++) basis[k] = Math.tanh(h[k]) * 0.6;
    return basis;
  }
}

export function computeLrvdcfColors(data, basisNet, camX, camY, camZ, outColors) {
  const n = data.count;
  const K = data.K;
  for (let i = 0; i < n; i++) {
    const px = data.positions[i * 3];
    const py = data.positions[i * 3 + 1];
    const pz = data.positions[i * 3 + 2];
    const dx = px - camX;
    const dy = py - camY;
    const dz = pz - camZ;
    const basis = basisNet.forwardViewDir(dx, dy, dz);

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
