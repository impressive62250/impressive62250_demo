/**
 * WebGPU LR-VDCF color via direction LUT (MLP precomputed at load on CPU).
 * Per frame: view dir → LUT sample → alpha blend. Avoids 144K full MLP passes that hang Windows TDR.
 */

const WGSL = /* wgsl */ `
struct Params {
  count: u32,
  K: u32,
  lutRes: u32,
  startIdx: u32,
  batchCount: u32,
  camX: f32,
  camY: f32,
  camZ: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> positions: array<f32>;
@group(0) @binding(2) var<storage, read> base_colors: array<f32>;
@group(0) @binding(3) var<storage, read> alphas: array<f32>;
@group(0) @binding(4) var<storage, read_write> colors: array<f32>;
@group(0) @binding(5) var<storage, read> direction_lut: array<f32>;

fn normalize3(v: vec3f) -> vec3f {
  let l = length(v);
  if (l < 1e-8) { return vec3f(0.0, 0.0, 1.0); }
  return v / l;
}

fn octaEncode(d: vec3f) -> vec2f {
  let inv = abs(d.x) + abs(d.y) + abs(d.z) + 1e-8;
  var nx = d.x / inv;
  var ny = d.y / inv;
  if (d.z < 0.0) {
    let ox = nx;
    let oy = ny;
    nx = (1.0 - abs(oy)) * select(-1.0, 1.0, ox >= 0.0);
    ny = (1.0 - abs(ox)) * select(-1.0, 1.0, oy >= 0.0);
  }
  return vec2f(nx, ny) * 0.5 + 0.5;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= params.batchCount) { return; }
  let i = params.startIdx + gid.x;
  if (i >= params.count) { return; }

  let px = positions[i * 3u];
  let py = positions[i * 3u + 1u];
  let pz = positions[i * 3u + 2u];
  let view = normalize3(vec3f(px - params.camX, py - params.camY, pz - params.camZ));
  let uv = octaEncode(view);
  let res = f32(params.lutRes);
  let maxIdx = res - 1.0;
  let u = clamp(uv.x, 0.0, 1.0) * maxIdx;
  let v = clamp(uv.y, 0.0, 1.0) * maxIdx;
  let x0 = u32(floor(u));
  let y0 = u32(floor(v));
  let x1 = min(x0 + 1u, u32(maxIdx));
  let y1 = min(y0 + 1u, u32(maxIdx));
  let tx = u - f32(x0);
  let ty = v - f32(y0);
  let stride = params.K * 3u;
  let i00 = (y0 * u32(res) + x0) * stride;
  let i10 = (y0 * u32(res) + x1) * stride;
  let i01 = (y1 * u32(res) + x0) * stride;
  let i11 = (y1 * u32(res) + x1) * stride;
  let alphaBase = i * params.K;

  var r = base_colors[i * 3u];
  var g = base_colors[i * 3u + 1u];
  var b = base_colors[i * 3u + 2u];

  for (var k = 0u; k < params.K; k++) {
    let o0 = k * 3u;
    let br = mix(
      mix(direction_lut[i00 + o0], direction_lut[i10 + o0], tx),
      mix(direction_lut[i01 + o0], direction_lut[i11 + o0], tx), ty);
    let bg = mix(
      mix(direction_lut[i00 + o0 + 1u], direction_lut[i10 + o0 + 1u], tx),
      mix(direction_lut[i01 + o0 + 1u], direction_lut[i11 + o0 + 1u], tx), ty);
    let bb = mix(
      mix(direction_lut[i00 + o0 + 2u], direction_lut[i10 + o0 + 2u], tx),
      mix(direction_lut[i01 + o0 + 2u], direction_lut[i11 + o0 + 2u], tx), ty);
    let a = alphas[alphaBase + k];
    r += a * br;
    g += a * bg;
    b += a * bb;
  }

  colors[i * 3u] = clamp(r, 0.0, 1.0);
  colors[i * 3u + 1u] = clamp(g, 0.0, 1.0);
  colors[i * 3u + 2u] = clamp(b, 0.0, 1.0);
}
`;

const BATCH_SIZE = 65536;
const READBACK_INTERVAL_MS = 33;

async function assertShaderOk(module) {
  const info = await module.getCompilationInfo();
  for (const msg of info.messages) {
    if (msg.type === "error") {
      throw new Error(`WGSL line ${msg.lineNum}: ${msg.message}`);
    }
  }
}

export class ColorCompute {
  constructor() {
    this.device = null;
    this.pipeline = null;
    this.ready = false;
    this.cachedColors = null;
    this.lutRes = 64;
    this.batchSize = BATCH_SIZE;
    this._readPending = false;
    this._updateInFlight = false;
    this._lastCam = [0, 0, 0];
    this._lastReadAt = 0;
    this._deviceLost = false;
  }

  async init(meta, lutData) {
    if (!navigator.gpu) throw new Error("WebGPU not available");
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) throw new Error("No WebGPU adapter");

    this.device = await adapter.requestDevice();
    this.device.lost.then((info) => {
      console.error("[LR-VDCF] WebGPU device lost:", info.message);
      this._deviceLost = true;
      this.ready = false;
    });

    this.K = meta.K;
    this.lutRes = lutData.res;
    this.lutOutDim = lutData.outDim;
    this.lutCpu = lutData.lut;

    const module = this.device.createShaderModule({ code: WGSL, label: "lrvdcf-lut-color" });
    await assertShaderOk(module);
    this.pipeline = this.device.createComputePipeline({
      label: "lrvdcf-lut-pipeline",
      layout: "auto",
      compute: { module, entryPoint: "main" },
    });
    this.ready = false;
    console.info(`[LR-VDCF] WebGPU LUT shader OK (${this.lutRes}×${this.lutRes} directions)`);
  }

  createSceneBuffers(data) {
    const dev = this.device;
    const mk = (arr, usage) => {
      const buf = dev.createBuffer({ size: arr.byteLength, usage });
      dev.queue.writeBuffer(buf, 0, arr);
      return buf;
    };
    this.count = data.count;
    this.cachedColors = new Float32Array(data.count * 3);
    this.cachedColors.set(data.baseColors);

    this.positionsBuf = mk(data.positions, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    this.baseBuf = mk(data.baseColors, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    this.alphaBuf = mk(data.alphas, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    this.colorsBuf = dev.createBuffer({
      size: this.cachedColors.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    dev.queue.writeBuffer(this.colorsBuf, 0, this.cachedColors);
    this.colorsReadback = dev.createBuffer({
      size: this.cachedColors.byteLength,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.lutBuf = mk(this.lutCpu, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);

    this.uniformBuffer = dev.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.positionsBuf } },
        { binding: 2, resource: { buffer: this.baseBuf } },
        { binding: 3, resource: { buffer: this.alphaBuf } },
        { binding: 4, resource: { buffer: this.colorsBuf } },
        { binding: 5, resource: { buffer: this.lutBuf } },
      ],
    });
    this.ready = !this._deviceLost;
    console.info(`[LR-VDCF] WebGPU color ready for ${this.count.toLocaleString()} Gaussians (LUT path)`);
  }

  writeUniforms(camX, camY, camZ, startIdx, batchCount) {
    const buf = new ArrayBuffer(32);
    const u32 = new Uint32Array(buf);
    const f32 = new Float32Array(buf);
    u32[0] = this.count;
    u32[1] = this.K;
    u32[2] = this.lutRes;
    u32[3] = startIdx;
    u32[4] = batchCount;
    f32[5] = camX;
    f32[6] = camY;
    f32[7] = camZ;
    this.device.queue.writeBuffer(this.uniformBuffer, 0, buf);
  }

  dispatchAll(camX, camY, camZ) {
    if (!this.ready || this._deviceLost) return;
    const encoder = this.device.createCommandEncoder({ label: "lrvdcf-color" });
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);

    for (let start = 0; start < this.count; start += this.batchSize) {
      const batchCount = Math.min(this.batchSize, this.count - start);
      this.writeUniforms(camX, camY, camZ, start, batchCount);
      pass.dispatchWorkgroups(Math.ceil(batchCount / 256));
    }
    pass.end();
    encoder.copyBufferToBuffer(this.colorsBuf, 0, this.colorsReadback, 0, this.count * 3 * 4);
    this.device.queue.submit([encoder.finish()]);
    this._readPending = true;
    this._lastCam = [camX, camY, camZ];
  }

  /** Non-blocking kickoff — call from render loop without await. */
  kickUpdate(camX, camY, camZ) {
    if (!this.ready || this._deviceLost || this._updateInFlight) return;
    const dx = camX - this._lastCam[0];
    const dy = camY - this._lastCam[1];
    const dz = camZ - this._lastCam[2];
    const moved = dx * dx + dy * dy + dz * dz > 1e-8;
    const stale = performance.now() - this._lastReadAt > READBACK_INTERVAL_MS;
    if (!moved && !stale && !this._readPending) return;

    this._updateInFlight = true;
    this.dispatchAll(camX, camY, camZ);
    this._pullReadback().finally(() => {
      this._updateInFlight = false;
    });
  }

  async _pullReadback() {
    if (!this._readPending || this._deviceLost) return;
    try {
      await this.colorsReadback.mapAsync(GPUMapMode.READ);
      const mapped = new Float32Array(this.colorsReadback.getMappedRange());
      this.colorsReadback.unmap();
      // Reject empty readback from a broken pipeline (would paint everything black).
      let sum = 0;
      const checkN = Math.min(mapped.length, 300);
      for (let i = 0; i < checkN; i++) sum += mapped[i];
      if (sum > 1e-6) {
        this.cachedColors.set(mapped);
        this._onColorsReady?.(this.cachedColors);
      }
      this._readPending = false;
      this._lastReadAt = performance.now();
    } catch (err) {
      console.warn("[LR-VDCF] GPU readback failed:", err);
      this._readPending = false;
      if (String(err).includes("lost") || String(err).includes("AbortError")) {
        this._deviceLost = true;
        this.ready = false;
      }
    }
  }

  getColors() {
    return this.cachedColors;
  }

  onColorsReady(cb) {
    this._onColorsReady = cb;
  }

  isDeviceLost() {
    return this._deviceLost;
  }

  async warmup(camX, camY, camZ) {
    if (!this.ready || this._deviceLost) return;
    this.dispatchAll(camX, camY, camZ);
    await this.device.queue.onSubmittedWorkDone();
    await this._pullReadback();
  }
}
