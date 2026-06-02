/**
 * Binary PLY loader for LR-VDCF Gaussian splats.
 * Expects: x,y,z, f_dc_0..2, alpha_0..K-1, opacity, scale_0..2, rot_0..3
 */

const SH_C0 = 0.28209479177387814;

function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

function findHeaderEndBytes(buffer) {
  const bytes = new Uint8Array(buffer);
  const patterns = [
    [101, 110, 100, 95, 104, 101, 97, 100, 101, 114, 10],
    [101, 110, 100, 95, 104, 101, 97, 100, 101, 114, 13, 10],
  ];
  for (const pat of patterns) {
    for (let i = 0; i <= bytes.length - pat.length; i++) {
      let ok = true;
      for (let j = 0; j < pat.length; j++) {
        if (bytes[i + j] !== pat[j]) {
          ok = false;
          break;
        }
      }
      if (ok) return i + pat.length;
    }
  }
  throw new Error("Invalid PLY: missing end_header");
}

export function readPlyHeader(buffer) {
  return readHeader(buffer);
}

/** @returns {'lrvdcf'|'standard3dgs'} */
export function detectPlySceneKind(properties) {
  const fRestCount = properties.filter((p) => p.startsWith("f_rest_")).length;
  const hasAlpha = properties.some((p) => p.startsWith("alpha_"));
  // Standard 3DGS exports use f_rest_* (typically 45 for SH3).
  if (fRestCount >= 9 || properties.includes("f_rest_0")) return "standard3dgs";
  if (hasAlpha) return "lrvdcf";
  throw new Error(
    "Unrecognized PLY: need standard 3DGS (f_rest_*) or LR-VDCF (alpha_*).",
  );
}

/** Infer max SH degree from f_rest_* count (3DGS: (degree+1)^2 - 1 rest coeffs per channel * 3). */
export function inferShDegreeFromProperties(properties) {
  const n = properties.filter((p) => p.startsWith("f_rest_")).length;
  if (n >= 45) return 3;
  if (n >= 24) return 2;
  if (n >= 9) return 1;
  return 0;
}

export async function loadPlyPositionsOnly(urlOrBuffer) {
  let buffer;
  if (urlOrBuffer instanceof ArrayBuffer) {
    buffer = urlOrBuffer;
  } else {
    const res = await fetch(urlOrBuffer);
    if (!res.ok) throw new Error(`Failed to fetch PLY: ${res.status}`);
    buffer = await res.arrayBuffer();
  }

  const { headerBytes, vertexCount, properties } = readHeader(buffer);
  const propIndex = Object.fromEntries(properties.map((p, i) => [p, i]));
  if (!("x" in propIndex) || !("y" in propIndex) || !("z" in propIndex)) {
    throw new Error("PLY missing x,y,z");
  }
  const stride = properties.length;
  const body = buffer.slice(headerBytes, headerBytes + vertexCount * stride * 4);
  const f32 = new Float32Array(body);
  const get = (name, i) => f32[i * stride + propIndex[name]];

  const positions = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    positions[i * 3] = get("x", i);
    positions[i * 3 + 1] = get("y", i);
    positions[i * 3 + 2] = get("z", i);
  }
  return { count: vertexCount, positions, properties };
}

export function detectPlySceneKindFromBuffer(buffer) {
  const { properties } = readHeader(buffer);
  return { kind: detectPlySceneKind(properties), properties };
}

function readHeader(buffer) {
  const headerBytes = findHeaderEndBytes(buffer);
  const header = new TextDecoder().decode(buffer.slice(0, headerBytes));

  const formatMatch = header.match(/format\s+(\S+)/);
  if (!formatMatch || formatMatch[1] !== "binary_little_endian") {
    const found = formatMatch ? formatMatch[1] : "unknown";
    throw new Error(`Unsupported PLY format "${found}" (need binary_little_endian)`);
  }

  const vertexMatch = header.match(/element vertex (\d+)/);
  if (!vertexMatch) throw new Error("PLY missing vertex count");
  const vertexCount = parseInt(vertexMatch[1], 10);

  const propLines = header
    .split(/\r?\n/)
    .filter((l) => l.startsWith("property float "))
    .map((l) => l.replace("property float ", ""));

  return { headerBytes, vertexCount, properties: propLines };
}

export async function loadLrvdcfPly(urlOrBuffer) {
  let buffer;
  if (urlOrBuffer instanceof ArrayBuffer) {
    buffer = urlOrBuffer;
  } else {
    const res = await fetch(urlOrBuffer);
    if (!res.ok) throw new Error(`Failed to fetch PLY: ${res.status}`);
    buffer = await res.arrayBuffer();
  }

  const { headerBytes, vertexCount, properties } = readHeader(buffer);
  if (detectPlySceneKind(properties) !== "lrvdcf") {
    throw new Error("Not an LR-VDCF PLY (missing alpha_* fields)");
  }
  const propIndex = Object.fromEntries(properties.map((p, i) => [p, i]));
  const stride = properties.length;
  const bodyBytes = vertexCount * stride * 4;
  const body = buffer.slice(headerBytes, headerBytes + bodyBytes);
  const f32 = new Float32Array(body);

  const get = (name, i) => f32[i * stride + propIndex[name]];

  const alphaNames = properties.filter((p) => p.startsWith("alpha_")).sort(
    (a, b) => parseInt(a.split("_")[1], 10) - parseInt(b.split("_")[1], 10),
  );
  const K = alphaNames.length;

  if (!("x" in propIndex) || !alphaNames.length) {
    throw new Error("Not an LR-VDCF PLY (missing f_dc / alpha_* fields)");
  }

  const positions = new Float32Array(vertexCount * 3);
  const fDc = new Float32Array(vertexCount * 3);
  const alphas = new Float32Array(vertexCount * K);
  const opacities = new Float32Array(vertexCount);
  const scales = new Float32Array(vertexCount * 3);
  const rotations = new Float32Array(vertexCount * 4);

  for (let i = 0; i < vertexCount; i++) {
    positions[i * 3] = get("x", i);
    positions[i * 3 + 1] = get("y", i);
    positions[i * 3 + 2] = get("z", i);

    fDc[i * 3] = get("f_dc_0", i);
    fDc[i * 3 + 1] = get("f_dc_1", i);
    fDc[i * 3 + 2] = get("f_dc_2", i);

    for (let k = 0; k < K; k++) {
      alphas[i * K + k] = get(alphaNames[k], i);
    }

    opacities[i] = sigmoid(get("opacity", i));
    scales[i * 3] = Math.exp(get("scale_0", i));
    scales[i * 3 + 1] = Math.exp(get("scale_1", i));
    scales[i * 3 + 2] = Math.exp(get("scale_2", i));

    rotations[i * 4] = get("rot_0", i);
    rotations[i * 4 + 1] = get("rot_1", i);
    rotations[i * 4 + 2] = get("rot_2", i);
    rotations[i * 4 + 3] = get("rot_3", i);
  }

  const baseColors = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount * 3; i++) {
    baseColors[i] = fDc[i] * SH_C0 + 0.5;
  }

  return {
    count: vertexCount,
    K,
    positions,
    fDc,
    baseColors,
    alphas,
    opacities,
    scales,
    rotations,
    properties,
  };
}

export { SH_C0 };
