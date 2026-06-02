/**
 * Scene camera: default test-view pose from 3DGS cameras.json + optional orbit drag.
 */

import * as THREE from "three";

function focal2fov(focal, pixels) {
  return 2 * Math.atan(pixels / (2 * focal));
}

export function invert4(m) {
  const a = m;
  const out = new Float32Array(16);
  const inv = new Float32Array(16);

  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];

  let det =
    a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  if (Math.abs(det) < 1e-12) return out;
  det = 1 / det;
  for (let i = 0; i < 16; i++) out[i] = inv[i] * det;
  return out;
}

export function w2cFromViewJson(cam) {
  // cameras.json stores W2C rotation (rows) + W2C translation (position), same as 3DGS export.
  const m = new Float32Array(16);
  m[0] = cam.rotation[0][0];
  m[1] = cam.rotation[1][0];
  m[2] = cam.rotation[2][0];
  m[3] = 0;
  m[4] = cam.rotation[0][1];
  m[5] = cam.rotation[1][1];
  m[6] = cam.rotation[2][1];
  m[7] = 0;
  m[8] = cam.rotation[0][2];
  m[9] = cam.rotation[1][2];
  m[10] = cam.rotation[2][2];
  m[11] = 0;
  m[12] = cam.position[0];
  m[13] = cam.position[1];
  m[14] = cam.position[2];
  m[15] = 1;
  return m;
}

/** Match 3DGS getProjectionMatrix (column-major WebGL). */
export function getProjectionMatrix3dgs(znear, zfar, fovX, fovY) {
  const tanHalfFovY = Math.tan(fovY / 2);
  const tanHalfFovX = Math.tan(fovX / 2);
  const top = tanHalfFovY * znear;
  const bottom = -top;
  const right = tanHalfFovX * znear;
  const left = -right;
  const zSign = 1.0;
  return new Float32Array([
    (2 * znear) / (right - left), 0, 0, 0,
    0, (2 * znear) / (top - bottom), 0, 0,
    (right + left) / (right - left), (top + bottom) / (top - bottom), (zSign * zfar) / (zfar - znear), zSign,
    0, 0, (-zfar * znear) / (zfar - znear), 0,
  ]);
}

export class SceneCamera {
  constructor(canvas) {
    this.canvas = canvas;
    this.viewJson = null;
    this.baseView = new Float32Array(16);
    this.baseProj = new Float32Array(16);
    this.orbit = { theta: 0, phi: 0, radius: 0 };
    this.target = [0, 0, 0];
    this._drag = false;
    this._lastX = 0;
    this._lastY = 0;
    this.znear = 0.01;
    this.zfar = 100;

    canvas.addEventListener("pointerdown", (e) => {
      this._drag = true;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this._drag) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      this.orbit.theta -= dx * 0.005;
      this.orbit.phi = Math.max(-1.2, Math.min(1.2, this.orbit.phi + dy * 0.005));
    });
    canvas.addEventListener("pointerup", () => {
      this._drag = false;
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.orbit.radius *= e.deltaY > 0 ? 1.08 : 0.92;
        this.orbit.radius = Math.max(0.05, Math.min(8, this.orbit.radius));
      },
      { passive: false },
    );
  }

  setFromViewJson(cam) {
    this.viewJson = cam;
    this.baseView.set(w2cFromViewJson(cam));
    const fovX = focal2fov(cam.fx, cam.width);
    const fovY = focal2fov(cam.fy, cam.height);
    this.znear = 0.01;
    this.zfar = 1000;
    this.baseProj.set(getProjectionMatrix3dgs(this.znear, this.zfar, fovX, fovY));
    const c2w = invert4(this.baseView);
    this.target = [c2w[12], c2w[13], c2w[14]];
    this.orbit = { theta: 0, phi: 0, radius: 1 };
    this._updateClipPlanes();
  }

  setDefaultFromBounds() {
    if (!this._boundsMin || !this._boundsMax) return;
    const mn = this._boundsMin;
    const mx = this._boundsMax;
    const cx = (mn[0] + mx[0]) / 2;
    const cy = (mn[1] + mx[1]) / 2;
    const cz = (mn[2] + mx[2]) / 2;
    const dx = mx[0] - mn[0];
    const dy = mx[1] - mn[1];
    const dz = mx[2] - mn[2];
    const radius = Math.max(dx, dy, dz) * 0.6 || 2;
    // Legacy SceneCamera only (not used by main viewer). Y-up here; live viewer uses COLMAP [0,-1,0].
    this.setFromLookAt([cx + radius * 0.5, cy + radius * 0.35, cz + radius], [cx, cy, cz], [0, 1, 0]);
  }

  /** eye / target / up in world space (GaussianSplats3D-style). */
  setFromLookAt(eye, target, up = [0, 1, 0]) {
    this.viewJson = null;
    this._eye = eye.slice();
    this.baseView.set(buildLookAtMatrix(eye, target, up));
    const dist = Math.hypot(eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]) || 1;
    const fovY = (60 * Math.PI) / 180;
    const fovX = fovY;
    this.znear = Math.max(0.01, dist / 200);
    this.zfar = dist * 8;
    this.baseProj.set(getProjectionMatrix3dgs(this.znear, this.zfar, fovX, fovY));
    this.target = target.slice();
    this.orbit = { theta: 0, phi: 0, radius: 1 };
  }

  setSceneBounds(min, max) {
    this._boundsMin = min.slice();
    this._boundsMax = max.slice();
    this._updateClipPlanes();
  }

  _updateClipPlanes() {
    if (!this.viewJson || !this._boundsMin || !this._boundsMax) return;
    const mn = this._boundsMin;
    const mx = this._boundsMax;
    const pos = this.getPosition();
    const corners = [
      [mn[0], mn[1], mn[2]], [mx[0], mn[1], mn[2]], [mn[0], mx[1], mn[2]], [mx[0], mx[1], mn[2]],
      [mn[0], mn[1], mx[2]], [mx[0], mn[1], mx[2]], [mn[0], mx[1], mx[2]], [mx[0], mx[1], mx[2]],
    ];
    let maxDist = 1;
    for (const c of corners) {
      const dx = c[0] - pos[0];
      const dy = c[1] - pos[1];
      const dz = c[2] - pos[2];
      maxDist = Math.max(maxDist, Math.hypot(dx, dy, dz));
    }
    this.znear = Math.max(0.01, maxDist / 500);
    this.zfar = maxDist * 4;
    const fovX = focal2fov(this.viewJson.fx, this.viewJson.width);
    const fovY = focal2fov(this.viewJson.fy, this.viewJson.height);
    this.baseProj.set(getProjectionMatrix3dgs(this.znear, this.zfar, fovX, fovY));
  }

  resetView() {
    if (this.viewJson) {
      this.setFromViewJson(this.viewJson);
      return;
    }
    if (!this._boundsMin || !this._boundsMax) return;
    const mn = this._boundsMin;
    const mx = this._boundsMax;
    this.target = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  }

  getPosition() {
    if (!this.viewJson) return this._eye ?? this.target;
    if (this.orbit.theta === 0 && this.orbit.phi === 0 && this.orbit.radius === 1) {
      const c2w = invert4(this.baseView);
      return [c2w[12], c2w[13], c2w[14]];
    }
    const c2w = invert4(this.baseView);
    const eye = [c2w[12], c2w[13], c2w[14]];
    const st = Math.sin(this.orbit.theta);
    const ct = Math.cos(this.orbit.theta);
    const sp = Math.sin(this.orbit.phi);
    const cp = Math.cos(this.orbit.phi);
    const dist = this.orbit.radius * 2;
    return [
      eye[0] + dist * cp * st,
      eye[1] + dist * sp,
      eye[2] + dist * cp * ct,
    ];
  }

  getViewMatrix() {
    if (!this.viewJson || (this.orbit.theta === 0 && this.orbit.phi === 0 && this.orbit.radius === 1)) {
      return this.baseView;
    }
    const c2w = invert4(this.baseView);
    const eye = [c2w[12], c2w[13], c2w[14]];
    const st = Math.sin(this.orbit.theta);
    const ct = Math.cos(this.orbit.theta);
    const sp = Math.sin(this.orbit.phi);
    const cp = Math.cos(this.orbit.phi);
    const dist = this.orbit.radius * 2;
    const offset = [dist * cp * st, dist * sp, dist * cp * ct];
    const newEye = [eye[0] + offset[0], eye[1] + offset[1], eye[2] + offset[2]];
    return buildLookAtMatrix(newEye, eye, [0, 1, 0]);
  }

  getProjectionMatrix() {
    return this.baseProj;
  }

  getFocalForViewport() {
    if (!this.viewJson) {
      const fovy = (60 * Math.PI) / 180;
      const h = this.canvas.height;
      return [h / 2 / Math.tan(fovy / 2), h / 2 / Math.tan(fovy / 2)];
    }
    const h = this.canvas.height;
    const w = this.canvas.width;
    const fovY = focal2fov(this.viewJson.fy, this.viewJson.height);
    const fovX = focal2fov(this.viewJson.fx, this.viewJson.width);
    return [w / (2 * Math.tan(fovX / 2)), h / (2 * Math.tan(fovY / 2))];
  }
}

export function sceneBoundsFromPositions(positions) {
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

/** Mass centroid — much better orbit target than AABB center for sparse outlier splats. */
export function sceneCentroidFromPositions(positions) {
  const n = positions.length / 3;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < n; i++) {
    sx += positions[i * 3];
    sy += positions[i * 3 + 1];
    sz += positions[i * 3 + 2];
  }
  return [sx / n, sy / n, sz / n];
}

/** Max distance from centroid to any Gaussian (tight framing radius). */
export function sceneRadiusFromPositions(positions, centroid = null) {
  const c = centroid ?? sceneCentroidFromPositions(positions);
  const n = positions.length / 3;
  let maxD = 0;
  for (let i = 0; i < n; i++) {
    const dx = positions[i * 3] - c[0];
    const dy = positions[i * 3 + 1] - c[1];
    const dz = positions[i * 3 + 2] - c[2];
    maxD = Math.max(maxD, Math.hypot(dx, dy, dz));
  }
  return maxD * 1.05;
}

function sceneFrameFromPositions(positions) {
  const bounds = sceneBoundsFromPositions(positions);
  const center = sceneCentroidFromPositions(positions);
  const radius = sceneRadiusFromPositions(positions, center);
  return { bounds, center, radius };
}

function sceneCenterFromBounds(min, max) {
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

/** Half-diagonal of scene AABB (fallback only). */
export function sceneRadiusFromBounds(min, max) {
  const dx = max[0] - min[0];
  const dy = max[1] - min[1];
  const dz = max[2] - min[2];
  return Math.max(dx, dy, dz) * 0.5;
}

function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Camera forward in world space from c2w (OpenGL camera looks down -Z). */
export function forwardFromC2w(c2w) {
  return normalize3([-c2w[8], -c2w[9], -c2w[10]]);
}

/** Look-at point along the camera optical axis. */
export function lookAtFromC2w(position, c2w, focusDist) {
  const forward = forwardFromC2w(c2w);
  return [
    position[0] + forward[0] * focusDist,
    position[1] + forward[1] * focusDist,
    position[2] + forward[2] * focusDist,
  ];
}

function focusDistanceAlongForward(position, forward, target, fallback) {
  const dx = target[0] - position[0];
  const dy = target[1] - position[1];
  const dz = target[2] - position[2];
  const dist = dx * forward[0] + dy * forward[1] + dz * forward[2];
  return dist > 1e-3 ? dist : fallback;
}

/** Camera distance so the scene fits in vertical FOV. */
function orbitDistanceForFrame(radius, fovYDeg) {
  const fovRad = (fovYDeg * Math.PI) / 180;
  const half = Math.max(fovRad / 2, 0.05);
  return (radius / Math.tan(half)) * 1.05;
}

function forEachOrbitControl(viewer, fn) {
  if (!viewer) return;
  const seen = new Set();
  for (const key of ["controls", "perspectiveControls", "orthographicControls"]) {
    const c = viewer[key];
    if (c && !seen.has(c)) {
      seen.add(c);
      fn(c);
    }
  }
}

/**
 * OrbitControls tuning from GaussianSplats3D Viewer.setupControls()
 * (see Kellogg demo: cu/cp/cla URL params + left-drag orbit / right-drag pan).
 */
export function configureOrbitControls(viewer, radius) {
  forEachOrbitControl(viewer, (controls) => {
    controls.rotateSpeed = 0.5;
    controls.minPolarAngle = 0.01;
    controls.maxPolarAngle = Math.PI - 0.01;
    controls.minAzimuthAngle = -Infinity;
    controls.maxAzimuthAngle = Infinity;
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.zoomSpeed = 1.0;
    controls.minDistance = Math.max(0.001, radius * 0.01);
    controls.maxDistance = Math.max(200, radius * 50);
  });
}

function viewerCanvasAspect(viewer) {
  const el = viewer.rootElement;
  if (!el?.clientWidth || !el?.clientHeight) return 16 / 9;
  return el.clientWidth / el.clientHeight;
}

/**
 * Kellogg demo defaults (Garden art=1 URL):
 * cu=0,-1,0  cp=0,1,0  cla=1,0,0
 * https://projects.markkellogg.org/threejs/demo_gaussian_splats_3d.php?art=1&cu=0,-1,0&cp=0,1,0&cla=1,0,0&sh=0
 */
export const COLMAP_CAMERA_UP = [0, -1, 0];

/** Persist pose for reset / Kellogg Viewer initialCamera* fields. */
export function syncViewerInitialCamera(viewer, position, lookAt, cameraUp = COLMAP_CAMERA_UP) {
  if (!viewer) return;
  const pos = new THREE.Vector3(position[0], position[1], position[2]);
  const tgt = new THREE.Vector3(lookAt[0], lookAt[1], lookAt[2]);
  const up = new THREE.Vector3(cameraUp[0], cameraUp[1], cameraUp[2]).normalize();
  if (viewer.initialCameraPosition) viewer.initialCameraPosition.copy(pos);
  if (viewer.initialCameraLookAt) viewer.initialCameraLookAt.copy(tgt);
  if (viewer.cameraUp) viewer.cameraUp.copy(up);
}

/**
 * Same sequence as GaussianSplats3D Viewer on init:
 * position → camera.up → lookAt(lookAt) → controls.target
 */
export function applyKelloggStyleCamera(
  viewer,
  position,
  lookAtPoint,
  cameraUp = COLMAP_CAMERA_UP,
  { fovYDeg, near, far } = {},
) {
  if (!viewer?.camera) return;

  const cam = viewer.camera;
  const up = new THREE.Vector3(cameraUp[0], cameraUp[1], cameraUp[2]).normalize();
  const tgt = new THREE.Vector3(lookAtPoint[0], lookAtPoint[1], lookAtPoint[2]);

  cam.position.set(position[0], position[1], position[2]);
  cam.up.copy(up);
  cam.lookAt(tgt);
  cam.updateMatrixWorld(true);

  forEachOrbitControl(viewer, (controls) => {
    controls.target.copy(tgt);
    controls.update();
  });

  syncViewerInitialCamera(viewer, position, lookAtPoint, cameraUp);

  if (cam.isPerspectiveCamera) {
    if (fovYDeg != null) cam.fov = fovYDeg;
    cam.aspect = viewerCanvasAspect(viewer);
    cam.near = near ?? 0.01;
    cam.far = far ?? 1000;
    cam.updateProjectionMatrix();
  }
}

/**
 * Apply 3DGS cameras.json-style view to a GaussianSplats3D Viewer (built-in orbit controls).
 * @param {Float32Array} positions Gaussian centers (for centroid / radius)
 */
export function applyViewJsonToViewer(viewer, cam, positions = null) {
  if (!viewer?.camera) return;

  const c2w = invert4(w2cFromViewJson(cam));
  const position = [c2w[12], c2w[13], c2w[14]];
  const fovY = focal2fov(cam.fy, cam.height) * (180 / Math.PI);

  let lookAt;
  let orbitTarget;
  let sceneRadius = 5;
  const forward = forwardFromC2w(c2w);

  if (positions?.length >= 3) {
    const frame = sceneFrameFromPositions(positions);
    sceneRadius = frame.radius;
    orbitTarget = frame.center;
    const focusDist = focusDistanceAlongForward(position, forward, orbitTarget, sceneRadius);
    lookAt = lookAtFromC2w(position, c2w, focusDist);
    configureOrbitControls(viewer, sceneRadius);
  } else {
    orbitTarget = null;
    lookAt = lookAtFromC2w(position, c2w, 3);
    configureOrbitControls(viewer, sceneRadius);
  }

  applyKelloggStyleCamera(viewer, position, lookAt, COLMAP_CAMERA_UP, {
    fovYDeg: fovY,
    near: 0.01,
    far: Math.max(1000, sceneRadius * 40),
  });

  if (orbitTarget) {
    forEachOrbitControl(viewer, (controls) => {
      controls.target.set(orbitTarget[0], orbitTarget[1], orbitTarget[2]);
      controls.update();
    });
  }

  return {
    position,
    lookAt,
    orbitTarget,
    cameraUp: COLMAP_CAMERA_UP,
    sceneRadius,
  };
}

/**
 * Default browse pose when no default_view.json (Kellogg-style offset from scene center).
 */
export function applyBoundsToViewer(viewer, positions) {
  if (!viewer?.camera || positions?.length < 3) return;
  const frame = sceneFrameFromPositions(positions);
  const lookAt = frame.center;
  const { radius } = frame;
  const dist = orbitDistanceForFrame(radius, 60);
  const position = [
    lookAt[0] + dist * 0.55,
    lookAt[1] + dist * 0.85,
    lookAt[2] + dist * 0.35,
  ];
  configureOrbitControls(viewer, radius);
  applyKelloggStyleCamera(viewer, position, lookAt, COLMAP_CAMERA_UP, {
    fovYDeg: 60,
    near: 0.01,
    far: Math.max(1000, radius * 40),
  });
  return { position, lookAt, cameraUp: COLMAP_CAMERA_UP, sceneRadius: radius };
}

/** Reset camera from a saved Kellogg-style pose (used by main.js reset button). */
export function applySavedKelloggView(viewer, saved) {
  if (!viewer || !saved) return;
  const { position, lookAt, cameraUp, sceneRadius, orbitTarget } = saved;
  configureOrbitControls(viewer, sceneRadius ?? 5);
  applyKelloggStyleCamera(viewer, position, lookAt, cameraUp ?? COLMAP_CAMERA_UP);
  if (orbitTarget) {
    forEachOrbitControl(viewer, (controls) => {
      controls.target.set(orbitTarget[0], orbitTarget[1], orbitTarget[2]);
      controls.update();
    });
  }
}

function buildLookAtMatrix(eye, center, up) {
  let fx = center[0] - eye[0];
  let fy = center[1] - eye[1];
  let fz = center[2] - eye[2];
  let len = Math.hypot(fx, fy, fz) || 1;
  fx /= len;
  fy /= len;
  fz /= len;

  let sx = up[1] * fz - up[2] * fy;
  let sy = up[2] * fx - up[0] * fz;
  let sz = up[0] * fy - up[1] * fx;
  len = Math.hypot(sx, sy, sz) || 1;
  sx /= len;
  sy /= len;
  sz /= len;

  const ux = sy * fz - sz * fy;
  const uy = sz * fx - sx * fz;
  const uz = sx * fy - sy * fx;

  return new Float32Array([
    sx, ux, -fx, 0,
    sy, uy, -fy, 0,
    sz, uz, -fz, 0,
    -(sx * eye[0] + sy * eye[1] + sz * eye[2]),
    -(ux * eye[0] + uy * eye[1] + uz * eye[2]),
    fx * eye[0] + fy * eye[1] + fz * eye[2],
    1,
  ]);
}
