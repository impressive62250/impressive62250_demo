/**
 * Legacy WebGL2 Gaussian splat renderer (unused — app uses @mkkellogg/gaussian-splats-3d).
 */

const MAX_SPLAT_PX = 192;

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_center;
layout(location = 1) in vec3 a_scale;
layout(location = 2) in vec4 a_rot;
layout(location = 3) in vec4 a_color;

uniform mat4 u_view;
uniform mat4 u_proj;
uniform vec2 u_focal;
uniform vec2 u_viewport;
uniform float u_max_px;

out vec4 v_color;
out vec2 v_quad;

const vec2 QUAD[4] = vec2[4](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0)
);

mat3 quatToMat(vec4 q) {
  float w = q.x, x = q.y, y = q.z, z = q.w;
  return mat3(
    1.0 - 2.0*(y*y + z*z), 2.0*(x*y - w*z), 2.0*(x*z + w*y),
    2.0*(x*y + w*z), 1.0 - 2.0*(x*x + z*z), 2.0*(y*z - w*x),
    2.0*(x*z - w*y), 2.0*(y*z + w*x), 1.0 - 2.0*(x*x + y*y)
  );
}

void main() {
  int quad = gl_VertexID % 4;
  v_quad = QUAD[quad];
  v_color = a_color;

  vec4 viewPos = u_view * vec4(a_center, 1.0);
  if (viewPos.z >= -0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float z = -viewPos.z;
  mat3 R = quatToMat(normalize(a_rot));
  mat3 S = mat3(a_scale.x,0,0, 0,a_scale.y,0, 0,0,a_scale.z);
  mat3 M = R * S;
  vec3 c0 = M * vec3(1,0,0);
  vec3 c1 = M * vec3(0,1,0);
  float radius = max(length(c0), length(c1)) * 1.6;

  vec2 px = u_focal * radius / max(z, 1e-4);
  px = min(px, vec2(u_max_px));
  vec2 offset = v_quad * px / u_viewport * 2.0;

  vec4 clip = u_proj * viewPos;
  clip.xy += offset * clip.w;
  gl_Position = clip;
}
`;

const FRAG = `#version 300 es
precision highp float;
in vec4 v_color;
in vec2 v_quad;
out vec4 fragColor;

void main() {
  float d2 = dot(v_quad, v_quad);
  if (d2 > 1.0) discard;
  float alpha = exp(-4.0 * d2) * v_color.a;
  if (alpha < 1.0/255.0) discard;
  fragColor = vec4(v_color.rgb * alpha, alpha);
}
`;

function createProgram(gl, vs, fs) {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

export function sceneBounds(positions) {
  const n = positions.length / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) {
      const v = positions[i * 3 + j];
      min[j] = Math.min(min[j], v);
      max[j] = Math.max(max[j], v);
    }
  }
  return { min, max };
}

export class SplatRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl) throw new Error("WebGL2 required");
    this.gl = gl;
    this.program = createProgram(gl, VERT, FRAG);
    this.uView = gl.getUniformLocation(this.program, "u_view");
    this.uProj = gl.getUniformLocation(this.program, "u_proj");
    this.uFocal = gl.getUniformLocation(this.program, "u_focal");
    this.uViewport = gl.getUniformLocation(this.program, "u_viewport");
    this.uMaxPx = gl.getUniformLocation(this.program, "u_max_px");

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    this.drawCount = 0;
    this._sortOrder = null;
    this._sortDepths = null;
    this._lastSortKey = "";
    this._sortFrame = 0;
  }

  setScene(data) {
    const gl = this.gl;
    const n = data.count;
    this.count = n;
    this.drawCount = n;
    this.bounds = sceneBounds(data.positions);

    this._srcPositions = data.positions;
    this._srcScales = data.scales;
    this._srcRotations = data.rotations;

    this.colorCpu = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      this.colorCpu[i * 4] = data.baseColors[i * 3];
      this.colorCpu[i * 4 + 1] = data.baseColors[i * 3 + 1];
      this.colorCpu[i * 4 + 2] = data.baseColors[i * 3 + 2];
      this.colorCpu[i * 4 + 3] = data.opacities[i];
    }

    const mk = (arr, usage) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, usage);
      return b;
    };

    this.centerBuf = mk(data.positions, gl.STATIC_DRAW);
    this.scaleBuf = mk(data.scales, gl.STATIC_DRAW);
    this.rotBuf = mk(data.rotations, gl.STATIC_DRAW);
    this.colorBuf = mk(this.colorCpu, gl.DYNAMIC_DRAW);

    this._sortOrder = new Uint32Array(n);
    this._sortDepths = new Float32Array(n);
    this._lastSortKey = "";
  }

  updateColors(rgbFloat) {
    const n = this.count;
    for (let i = 0; i < n; i++) {
      this.colorCpu[i * 4] = rgbFloat[i * 3];
      this.colorCpu[i * 4 + 1] = rgbFloat[i * 3 + 1];
      this.colorCpu[i * 4 + 2] = rgbFloat[i * 3 + 2];
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.colorCpu);
  }

  _sortKey(viewMatrix) {
    return `${viewMatrix[12].toFixed(2)},${viewMatrix[13].toFixed(2)},${viewMatrix[14].toFixed(2)}`;
  }

  _maybeSort(viewMatrix) {
    this._sortFrame++;
    if (this._sortFrame < 3) return;
    const key = this._sortKey(viewMatrix);
    if (key === this._lastSortKey && this._sortFrame % 8 !== 0) return;
    this._lastSortKey = key;

    const n = this.count;
    const m = viewMatrix;
    const pos = this._srcPositions;
    const depths = this._sortDepths;
    const order = this._sortOrder;

    for (let i = 0; i < n; i++) {
      const j = i * 3;
      depths[i] = m[2] * pos[j] + m[6] * pos[j + 1] + m[10] * pos[j + 2] + m[14];
    }
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => depths[b] - depths[a]);

    const reorder = (src, stride) => {
      const dst = new Float32Array(n * stride);
      for (let i = 0; i < n; i++) {
        const si = order[i] * stride;
        const di = i * stride;
        for (let k = 0; k < stride; k++) dst[di + k] = src[si + k];
      }
      return dst;
    };

    const gl = this.gl;
    const centers = reorder(this._srcPositions, 3);
    const scales = reorder(this._srcScales, 3);
    const rots = reorder(this._srcRotations, 4);
    const colors = reorder(this.colorCpu, 4);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.centerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, centers, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.scaleBuf);
    gl.bufferData(gl.ARRAY_BUFFER, scales, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rotBuf);
    gl.bufferData(gl.ARRAY_BUFFER, rots, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
  }

  draw(viewMatrix, projMatrix, focalPx = null) {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0 || !this.drawCount) return;

    this._maybeSort(viewMatrix);

    gl.viewport(0, 0, w, h);
    gl.clearColor(0.02, 0.02, 0.04, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uView, false, viewMatrix);
    gl.uniformMatrix4fv(this.uProj, false, projMatrix);
    const fy = focalPx ? focalPx[1] : h / 2 / Math.tan(((60 * Math.PI) / 180) / 2);
    const fx = focalPx ? focalPx[0] : fy;
    gl.uniform2f(this.uFocal, fx, fy);
    gl.uniform2f(this.uViewport, w, h);
    gl.uniform1f(this.uMaxPx, MAX_SPLAT_PX);

    const bind = (loc, buf, size) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(loc, 1);
    };

    bind(0, this.centerBuf, 3);
    bind(1, this.scaleBuf, 3);
    bind(2, this.rotBuf, 4);
    bind(3, this.colorBuf, 4);

    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.drawCount);
  }

  dispose() {
    this.count = 0;
    this.drawCount = 0;
  }
}
