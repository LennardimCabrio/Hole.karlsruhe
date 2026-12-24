import * as THREE from 'three';

export const ARENA_HALF = 110;
export const ARENA_SIZE = 220;
export const FAN_PIVOT_X = 0;
export const FAN_PIVOT_Z = -58;
export const KAISER_Z = -12;
export const KRIEGS_Z = 42;
export const ZIRKEL_RADIUS = 28;
export const OUTER_RING_X = 86;
export const OUTER_RING_Z = 82;

const RADIAL_ANGLES_DEG = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75];
const RADIAL_RAYS = RADIAL_ANGLES_DEG.map((deg) => {
  const rad = (deg * Math.PI) / 180;
  return {
    deg,
    dx: Math.sin(rad),
    dz: Math.cos(rad),
    halfWidth: deg === 0 ? 5.2 : (Math.abs(deg) % 30 === 0 ? 3.2 : 2.5),
  };
});

// High-value Karlsruhe hotspots for bot cluster navigation
export const KARLSRUHE_HOTSPOTS = [
  { name: 'Marktplatz', x: 0, z: 6 },
  { name: 'Kaiserstraße Ost', x: 46, z: -12 },
  { name: 'Kaiserstraße West', x: -46, z: -12 },
  { name: 'Schlossplatz', x: 0, z: -38 },
  { name: 'Schlossgarten', x: 0, z: -84 },
  { name: 'Schlossgarten Ost', x: 52, z: -76 },
  { name: 'Schlossgarten West', x: -52, z: -76 },
  { name: 'Ettlinger Tor', x: 24, z: 54 },
  { name: 'ZKM Vorplatz', x: -60, z: 60 },
  { name: 'Kriegsstraße Mitte', x: -6, z: 42 },
  { name: 'Südstadt Ost', x: 58, z: 62 },
  { name: 'Weststadt', x: -64, z: 20 },
];

// ---------- Deterministic RNG ----------
function createRng(seed = 76133) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------- Spatial Grid ----------
export class SpatialGrid {
  constructor(minBound = -114, maxBound = 114, cellSize = 12) {
    this.min = minBound;
    this.max = maxBound;
    this.cellSize = cellSize;
    this.cols = Math.ceil((maxBound - minBound) / cellSize);
    this.cells = new Array(this.cols * this.cols);
    for (let i = 0; i < this.cells.length; i++) {
      this.cells[i] = [];
    }
  }

  _coordToCell(v) {
    const idx = Math.floor((v - this.min) / this.cellSize);
    if (idx < 0) return 0;
    if (idx >= this.cols) return this.cols - 1;
    return idx;
  }

  _index(cx, cz) {
    return cz * this.cols + cx;
  }

  clear() {
    for (let i = 0; i < this.cells.length; i++) {
      this.cells[i].length = 0;
    }
  }

  insert(prop) {
    const cx = this._coordToCell(prop.x);
    const cz = this._coordToCell(prop.z);
    const idx = this._index(cx, cz);
    prop.gridIndex = idx;
    this.cells[idx].push(prop);
  }

  remove(prop) {
    const idx = prop.gridIndex;
    if (idx === undefined || idx < 0) return;
    const bucket = this.cells[idx];
    const pos = bucket.indexOf(prop);
    if (pos !== -1) {
      bucket[pos] = bucket[bucket.length - 1];
      bucket.pop();
    }
    prop.gridIndex = -1;
  }

  update(prop) {
    const cx = this._coordToCell(prop.x);
    const cz = this._coordToCell(prop.z);
    const newIdx = this._index(cx, cz);
    if (newIdx !== prop.gridIndex) {
      this.remove(prop);
      prop.gridIndex = newIdx;
      this.cells[newIdx].push(prop);
    }
  }

  queryRadius(x, z, radius, out = []) {
    out.length = 0;
    const minCx = this._coordToCell(x - radius);
    const maxCx = this._coordToCell(x + radius);
    const minCz = this._coordToCell(z - radius);
    const maxCz = this._coordToCell(z + radius);
    const rSq = radius * radius;
    for (let cz = minCz; cz <= maxCz; cz++) {
      const rowOffset = cz * this.cols;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.cells[rowOffset + cx];
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          const dx = p.x - x;
          const dz = p.z - z;
          if (dx * dx + dz * dz <= rSq) {
            out.push(p);
          }
        }
      }
    }
    return out;
  }
}

// ---------- Geometry Merge Utility ----------
const _tmpMat = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpScale = new THREE.Vector3();
const _tmpColor = new THREE.Color();

function createPartGeometry(part) {
  switch (part.type) {
    case 'box':
      return new THREE.BoxGeometry(part.w ?? 1, part.h ?? 1, part.d ?? 1);
    case 'cyl':
      return new THREE.CylinderGeometry(
        part.rt ?? part.r ?? 0.5,
        part.rb ?? part.r ?? 0.5,
        part.h ?? 1,
        part.seg ?? 10
      );
    case 'cone':
      return new THREE.ConeGeometry(part.r ?? 0.5, part.h ?? 1, part.seg ?? 8);
    case 'sphere':
      return new THREE.SphereGeometry(part.r ?? 0.5, part.seg ?? 8, part.vseg ?? 6);
    case 'octa':
      return new THREE.OctahedronGeometry(part.r ?? 0.5, 0);
    case 'dodeca':
      return new THREE.DodecahedronGeometry(part.r ?? 0.5, 0);
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

function mergeColoredParts(parts) {
  let totalVerts = 0;
  const baked = [];

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const raw = createPartGeometry(p);
    const geo = raw.index ? raw.toNonIndexed() : raw;
    if (geo !== raw) raw.dispose();

    _tmpPos.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
    _tmpEuler.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
    geo.applyMatrix4(_tmpMat);

    const posAttr = geo.attributes.position;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    totalVerts += posAttr.count;
    baked.push({ geo, color: p.color ?? 0xffffff });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let i = 0; i < baked.length; i++) {
    const { geo, color } = baked[i];
    const posArr = geo.attributes.position.array;
    const normArr = geo.attributes.normal.array;
    const count = geo.attributes.position.count;
    positions.set(posArr, offset * 3);
    normals.set(normArr, offset * 3);

    _tmpColor.setHex(color);
    for (let v = 0; v < count; v++) {
      const idx = (offset + v) * 3;
      colors[idx] = _tmpColor.r;
      colors[idx + 1] = _tmpColor.g;
      colors[idx + 2] = _tmpColor.b;
    }
    offset += count;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

// ---------- Stencil-aware Ground Material ----------
function makeGroundMaterial(color, roughness = 0.92, metalness = 0.0, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    stencilWrite: true,
    stencilWriteMask: 0x00,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
    ...extra,
  });
}

// ---------- Road / Landmark Exclusion Checks ----------
function isNearRadialRoad(x, z, padding = 0) {
  const vx = x - FAN_PIVOT_X;
  const vz = z - FAN_PIVOT_Z;
  if (vz < -4) return false;
  const distFromPivot = Math.hypot(vx, vz);
  if (distFromPivot > 175) return false;

  for (let i = 0; i < RADIAL_RAYS.length; i++) {
    const r = RADIAL_RAYS[i];
    const proj = vx * r.dx + vz * r.dz;
    if (proj < 14 || proj > 165) continue;
    const perp = Math.abs(vx * -r.dz + vz * r.dx);
    if (perp < r.halfWidth + padding) return true;
  }
  return false;
}

function isOnRoad(x, z, padding = 0) {
  // Kaiserstraße (East-West)
  if (Math.abs(z - KAISER_Z) < 5.6 + padding && Math.abs(x) < 109) return true;
  // Kriegsstraße (East-West)
  if (Math.abs(z - KRIEGS_Z) < 4.2 + padding && Math.abs(x) < 109) return true;
  // Outer south ring road
  if (Math.abs(z - OUTER_RING_Z) < 3.4 + padding && Math.abs(x) < 92) return true;
  // Outer side ring roads
  if (Math.abs(Math.abs(x) - OUTER_RING_X) < 3.4 + padding && z > -24 && z < 88) return true;
  // Zirkel arc south of Schloss
  const dPivot = Math.hypot(x - FAN_PIVOT_X, z - FAN_PIVOT_Z);
  if (z >= FAN_PIVOT_Z - 2 && Math.abs(dPivot - ZIRKEL_RADIUS) < 3.2 + padding) return true;
  // Radial fan roads
  if (isNearRadialRoad(x, z, padding)) return true;
  return false;
}

function isInLandmarkZone(x, z, pad = 2) {
  // Schloss Karlsruhe + courtyard
  if (Math.abs(x) < 28 + pad && z > -76 - pad && z < -46 + pad) return true;
  // Marktplatz core
  if (Math.abs(x) < 11 + pad && z > -5 - pad && z < 20 + pad) return true;
  // Rathaus
  if (Math.hypot(x - -21, z - 4) < 10.5 + pad) return true;
  // Stadtkirche
  if (Math.hypot(x - 21, z - 4) < 10.5 + pad) return true;
  // Ettlinger Tor
  if (Math.hypot(x - 22, z - 54) < 12.5 + pad) return true;
  // ZKM
  if (Math.abs(x - -64) < 22 + pad && Math.abs(z - 62) < 12 + pad) return true;
  // Schlossgarten pond
  if (Math.hypot(x - -38, z - -84) < 11 + pad) return true;
  return false;
}

// ---------- Shared Prop Geometry Cache ----------
let cachedPropGeometries = null;
let sharedPropMaterial = null;

function getSharedPropMaterial() {
  if (!sharedPropMaterial) {
    sharedPropMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.08,
    });
  }
  return sharedPropMaterial;
}

function buildGeometryLibrary() {
  if (cachedPropGeometries) return cachedPropGeometries;

  const lib = {};

  // --- Tier 1: Tiny ---
  lib.bollard = mergeColoredParts([
    { type: 'cyl', r: 0.14, h: 0.85, y: 0.425, seg: 6, color: 0x3b4252 },
    { type: 'cyl', r: 0.148, h: 0.12, y: 0.72, seg: 6, color: 0xf6c431 },
  ]);
  lib.lamp = mergeColoredParts([
    { type: 'cyl', rt: 0.07, rb: 0.12, h: 3.1, y: 1.55, seg: 6, color: 0x2f3640 },
    { type: 'box', w: 0.48, h: 0.14, d: 0.24, y: 3.12, x: 0.16, color: 0x4b5563 },
    { type: 'box', w: 0.34, h: 0.1, d: 0.18, y: 3.04, x: 0.18, color: 0xfff3b0 },
  ]);
  lib.bench = mergeColoredParts([
    { type: 'box', w: 1.55, h: 0.1, d: 0.5, y: 0.42, color: 0x9c6644 },
    { type: 'box', w: 1.55, h: 0.38, d: 0.08, y: 0.68, z: -0.22, rx: -0.18, color: 0x9c6644 },
    { type: 'box', w: 0.1, h: 0.44, d: 0.42, x: -0.62, y: 0.22, color: 0x2b2d42 },
    { type: 'box', w: 0.1, h: 0.44, d: 0.42, x: 0.62, y: 0.22, color: 0x2b2d42 },
  ]);
  lib.trashcan = mergeColoredParts([
    { type: 'cyl', rt: 0.28, rb: 0.24, h: 0.88, y: 0.44, seg: 8, color: 0x2d6a4f },
    { type: 'cyl', r: 0.3, h: 0.1, y: 0.88, seg: 8, color: 0x1b4332 },
  ]);
  lib.escooter = mergeColoredParts([
    { type: 'box', w: 0.22, h: 0.07, d: 0.92, y: 0.14, color: 0x06b6d4 },
    { type: 'cyl', r: 0.1, h: 0.08, y: 0.1, z: 0.42, rz: Math.PI / 2, seg: 8, color: 0x1f2937 },
    { type: 'cyl', r: 0.1, h: 0.08, y: 0.1, z: -0.42, rz: Math.PI / 2, seg: 8, color: 0x1f2937 },
    { type: 'box', w: 0.06, h: 0.92, d: 0.06, y: 0.56, z: 0.38, rx: -0.15, color: 0x1f2937 },
    { type: 'box', w: 0.44, h: 0.06, d: 0.06, y: 0.99, z: 0.31, color: 0x06b6d4 },
  ]);
  lib.bike = mergeColoredParts([
    { type: 'cyl', r: 0.26, h: 0.06, y: 0.26, z: 0.48, rz: Math.PI / 2, seg: 8, color: 0x1f2937 },
    { type: 'cyl', r: 0.26, h: 0.06, y: 0.26, z: -0.48, rz: Math.PI / 2, seg: 8, color: 0x1f2937 },
    { type: 'box', w: 0.07, h: 0.08, d: 0.78, y: 0.52, color: 0xe63946 },
    { type: 'box', w: 0.06, h: 0.56, d: 0.06, y: 0.58, z: 0.38, rx: -0.2, color: 0x374151 },
    { type: 'box', w: 0.46, h: 0.05, d: 0.06, y: 0.84, z: 0.32, color: 0x374151 },
    { type: 'box', w: 0.18, h: 0.06, d: 0.26, y: 0.7, z: -0.2, color: 0x1f2937 },
  ]);
  lib.bush = mergeColoredParts([
    { type: 'dodeca', r: 0.55, y: 0.45, color: 0x4ea832 },
    { type: 'dodeca', r: 0.4, x: 0.35, y: 0.35, z: 0.15, color: 0x3d8b28 },
    { type: 'dodeca', r: 0.36, x: -0.28, y: 0.32, z: -0.18, color: 0x5dc43e },
  ]);

  const pedShirts = [0xe63946, 0x2563eb, 0xf59e0b, 0x10b981, 0x8b5cf6, 0xec4899];
  lib.pedestrians = pedShirts.map((shirt) =>
    mergeColoredParts([
      { type: 'box', w: 0.28, h: 0.52, d: 0.2, y: 0.26, color: 0x2b3446 },
      { type: 'box', w: 0.38, h: 0.56, d: 0.24, y: 0.78, color: shirt },
      { type: 'sphere', r: 0.18, y: 1.24, seg: 7, vseg: 5, color: 0xf1c27d },
    ])
  );

  // --- Tier 2: Small ---
  const carColors = [0xd62828, 0x2a6f97, 0xf4a261, 0xe9ecef, 0x2a9d8f, 0xf6c431, 0x6d597a];
  lib.cars = carColors.map((col) =>
    mergeColoredParts([
      { type: 'box', w: 1.8, h: 0.65, d: 3.6, y: 0.58, color: col },
      { type: 'box', w: 1.56, h: 0.54, d: 1.9, y: 1.12, z: -0.15, color: col },
      { type: 'box', w: 1.59, h: 0.4, d: 1.72, y: 1.12, z: -0.15, color: 0x334155 },
      { type: 'box', w: 1.4, h: 0.14, d: 0.1, y: 0.66, z: 1.8, color: 0xfff3b0 },
      { type: 'box', w: 1.4, h: 0.14, d: 0.1, y: 0.66, z: -1.8, color: 0xef4444 },
      { type: 'cyl', r: 0.33, h: 0.24, x: -0.88, y: 0.33, z: 1.12, rz: Math.PI / 2, seg: 8, color: 0x1e222a },
      { type: 'cyl', r: 0.33, h: 0.24, x: 0.88, y: 0.33, z: 1.12, rz: Math.PI / 2, seg: 8, color: 0x1e222a },
      { type: 'cyl', r: 0.33, h: 0.24, x: -0.88, y: 0.33, z: -1.12, rz: Math.PI / 2, seg: 8, color: 0x1e222a },
      { type: 'cyl', r: 0.33, h: 0.24, x: 0.88, y: 0.33, z: -1.12, rz: Math.PI / 2, seg: 8, color: 0x1e222a },
    ])
  );

  const stallColors = [0xe53935, 0x1e88e5, 0xf6c431, 0x43a047];
  lib.stalls = stallColors.map((col) =>
    mergeColoredParts([
      { type: 'box', w: 2.8, h: 0.95, d: 1.7, y: 0.475, color: 0x9c6644 },
      { type: 'box', w: 2.5, h: 0.25, d: 0.85, y: 1.05, z: 0.28, color: 0xf4e4c1 },
      { type: 'box', w: 0.1, h: 1.6, d: 0.1, x: -1.3, y: 1.5, z: -0.75, color: 0x6b4f3a },
      { type: 'box', w: 0.1, h: 1.6, d: 0.1, x: 1.3, y: 1.5, z: -0.75, color: 0x6b4f3a },
      { type: 'box', w: 0.1, h: 1.6, d: 0.1, x: -1.3, y: 1.5, z: 0.75, color: 0x6b4f3a },
      { type: 'box', w: 0.1, h: 1.6, d: 0.1, x: 1.3, y: 1.5, z: 0.75, color: 0x6b4f3a },
      { type: 'box', w: 3.1, h: 0.18, d: 2.2, y: 2.35, rx: 0.16, color: col },
      { type: 'box', w: 3.12, h: 0.12, d: 0.35, y: 2.22, z: 0.95, color: 0xffffff },
    ])
  );

  lib.treeRound = mergeColoredParts([
    { type: 'cyl', rt: 0.24, rb: 0.34, h: 2.2, y: 1.1, seg: 6, color: 0x7a5438 },
    { type: 'dodeca', r: 1.65, y: 3.1, color: 0x3f9142 },
    { type: 'dodeca', r: 1.15, x: 0.7, y: 2.65, z: 0.5, color: 0x52b758 },
    { type: 'dodeca', r: 1.05, x: -0.65, y: 2.8, z: -0.45, color: 0x2d6a4f },
  ]);
  lib.treePine = mergeColoredParts([
    { type: 'cyl', rt: 0.2, rb: 0.28, h: 1.6, y: 0.8, seg: 6, color: 0x6c482e },
    { type: 'cone', r: 1.55, h: 2.6, y: 2.5, seg: 7, color: 0x236243 },
    { type: 'cone', r: 1.15, h: 2.2, y: 3.9, seg: 7, color: 0x2d7a53 },
    { type: 'cone', r: 0.72, h: 1.7, y: 5.05, seg: 7, color: 0x3a9465 },
  ]);
  lib.tramStop = mergeColoredParts([
    { type: 'box', w: 4.4, h: 0.16, d: 1.8, y: 0.08, color: 0x9ca3af },
    { type: 'box', w: 3.8, h: 2.15, d: 0.12, y: 1.15, z: -0.72, color: 0x93c5fd },
    { type: 'box', w: 0.14, h: 2.3, d: 0.14, x: -1.85, y: 1.15, z: -0.72, color: 0x334155 },
    { type: 'box', w: 0.14, h: 2.3, d: 0.14, x: 1.85, y: 1.15, z: -0.72, color: 0x334155 },
    { type: 'box', w: 4.2, h: 0.18, d: 1.9, y: 2.34, color: 0xe53935 },
    { type: 'box', w: 0.24, h: 0.9, d: 0.24, x: 2.0, y: 2.75, z: 0.35, color: 0xf6c431 },
  ]);

  // --- Tier 3: Medium ---
  // Iconic KVV Yellow-Red Straßenbahn (2 coupled sections)
  lib.kvvTram = mergeColoredParts([
    // Rear & front body yellow
    { type: 'box', w: 2.1, h: 2.1, d: 8.6, y: 1.48, color: 0xf6c431 },
    // Lower red stripe
    { type: 'box', w: 2.14, h: 0.72, d: 8.64, y: 0.74, color: 0xd92626 },
    // Dark roof & HVAC
    { type: 'box', w: 1.96, h: 0.26, d: 8.4, y: 2.64, color: 0x374151 },
    { type: 'box', w: 1.2, h: 0.28, d: 1.8, y: 2.86, z: -1.6, color: 0x9ca3af },
    { type: 'box', w: 1.2, h: 0.28, d: 1.8, y: 2.86, z: 1.8, color: 0x9ca3af },
    // Articulation bellows
    { type: 'box', w: 1.98, h: 2.0, d: 0.65, y: 1.48, color: 0x1f2937 },
    // Side windows strip
    { type: 'box', w: 2.15, h: 0.76, d: 3.4, y: 1.86, z: 2.15, color: 0x1e293b },
    { type: 'box', w: 2.15, h: 0.76, d: 3.4, y: 1.86, z: -2.15, color: 0x1e293b },
    // Windshields
    { type: 'box', w: 1.82, h: 0.85, d: 0.14, y: 1.82, z: 4.3, color: 0x0f172a },
    { type: 'box', w: 1.82, h: 0.85, d: 0.14, y: 1.82, z: -4.3, color: 0x0f172a },
    // Headlights
    { type: 'box', w: 0.42, h: 0.18, d: 0.12, x: -0.62, y: 0.9, z: 4.34, color: 0xfff8c5 },
    { type: 'box', w: 0.42, h: 0.18, d: 0.12, x: 0.62, y: 0.9, z: 4.34, color: 0xfff8c5 },
    // Pantograph
    { type: 'box', w: 0.08, h: 0.85, d: 0.08, y: 3.1, z: 2.6, rx: 0.35, color: 0x111827 },
    { type: 'box', w: 1.15, h: 0.07, d: 0.12, y: 3.48, z: 2.45, color: 0x111827 },
  ]);

  const smallWallPalette = [0xf2e5d0, 0xe8d5c4, 0xd8e2dc, 0xf8edeb, 0xe5d9c5];
  const smallRoofPalette = [0xb5483a, 0x9e3b2e, 0x4b5563, 0xa8553d];
  lib.smallHouses = smallWallPalette.map((wall, idx) => {
    const roof = smallRoofPalette[idx % smallRoofPalette.length];
    return mergeColoredParts([
      { type: 'box', w: 5.2, h: 4.6, d: 5.2, y: 2.3, color: wall },
      { type: 'box', w: 5.4, h: 0.45, d: 5.4, y: 0.22, color: 0x9ca3af },
      { type: 'cone', r: 4.15, h: 2.3, y: 5.75, ry: Math.PI / 4, seg: 4, color: roof },
      // Windows front/back
      { type: 'box', w: 0.85, h: 1.0, d: 0.12, x: -1.35, y: 3.2, z: 2.62, color: 0x3b4d6b },
      { type: 'box', w: 0.85, h: 1.0, d: 0.12, x: 1.35, y: 3.2, z: 2.62, color: 0x3b4d6b },
      { type: 'box', w: 0.85, h: 1.0, d: 0.12, x: -1.35, y: 1.6, z: 2.62, color: 0x3b4d6b },
      { type: 'box', w: 0.85, h: 1.0, d: 0.12, x: 1.35, y: 1.6, z: 2.62, color: 0x3b4d6b },
      { type: 'box', w: 0.85, h: 1.0, d: 0.12, x: -1.35, y: 3.2, z: -2.62, color: 0x3b4d6b },
      { type: 'box', w: 0.85, h: 1.0, d: 0.12, x: 1.35, y: 3.2, z: -2.62, color: 0x3b4d6b },
    ]);
  });

  // --- Tier 4: Large ---
  const bigWallPalette = [0xebe0cc, 0xdccbb4, 0xd2dce6, 0xe7dcd6];
  const bigRoofPalette = [0x8c3b2f, 0x475569, 0x9b4d3a, 0x3b4252];
  lib.bigBlocks = bigWallPalette.map((wall, idx) => {
    const roof = bigRoofPalette[idx % bigRoofPalette.length];
    return mergeColoredParts([
      { type: 'box', w: 9.2, h: 7.4, d: 7.8, y: 3.7, color: wall },
      { type: 'box', w: 9.45, h: 1.5, d: 8.05, y: 0.75, color: 0x7c8594 },
      { type: 'box', w: 9.6, h: 0.45, d: 8.2, y: 7.45, color: 0xbcb3a3 },
      { type: 'box', w: 8.2, h: 1.6, d: 6.4, y: 8.45, color: roof },
      // Window bands
      { type: 'box', w: 7.8, h: 0.95, d: 0.15, y: 5.8, z: 3.92, color: 0x324560 },
      { type: 'box', w: 7.8, h: 0.95, d: 0.15, y: 3.9, z: 3.92, color: 0x324560 },
      { type: 'box', w: 7.8, h: 0.95, d: 0.15, y: 2.2, z: 3.92, color: 0x324560 },
      { type: 'box', w: 7.8, h: 0.95, d: 0.15, y: 5.8, z: -3.92, color: 0x324560 },
      { type: 'box', w: 7.8, h: 0.95, d: 0.15, y: 3.9, z: -3.92, color: 0x324560 },
      { type: 'box', w: 0.15, h: 0.95, d: 5.8, x: 4.62, y: 5.8, color: 0x324560 },
      { type: 'box', w: 0.15, h: 0.95, d: 5.8, x: -4.62, y: 5.8, color: 0x324560 },
    ]);
  });

  // --- Landmarks ---
  // 1. Marktbrunnen (Tier 3)
  lib.marktbrunnen = mergeColoredParts([
    { type: 'cyl', r: 3.1, h: 0.35, y: 0.175, seg: 8, color: 0xc2b8a8 },
    { type: 'cyl', r: 2.5, h: 0.65, y: 0.52, seg: 8, color: 0xd6cfc2 },
    { type: 'cyl', r: 2.15, h: 0.35, y: 0.72, seg: 8, color: 0x38bdf8 },
    { type: 'cyl', rt: 0.35, rb: 0.55, h: 3.3, y: 2.1, seg: 8, color: 0xb78b56 },
    { type: 'cyl', rt: 0.95, rb: 0.4, h: 0.45, y: 2.4, seg: 8, color: 0xc9a26d },
    { type: 'sphere', r: 0.42, y: 3.95, seg: 8, vseg: 6, color: 0xf6c431 },
  ]);

  // 2. Karlsruher Pyramide (Tier 3, iconic red sandstone)
  lib.pyramide = mergeColoredParts([
    { type: 'box', w: 7.4, h: 0.48, d: 7.4, y: 0.24, color: 0xb9aba0 },
    { type: 'box', w: 6.1, h: 0.42, d: 6.1, y: 0.66, color: 0xa63f38 },
    { type: 'cone', r: 3.9, h: 7.6, y: 4.65, ry: Math.PI / 4, seg: 4, color: 0xb8463e },
    { type: 'cone', r: 0.75, h: 1.4, y: 7.8, ry: Math.PI / 4, seg: 4, color: 0xcf594f },
    { type: 'box', w: 1.15, h: 1.45, d: 0.4, y: 1.55, z: 2.55, color: 0x7a2b26 },
  ]);

  // 3. Rathaus (Tier 4)
  lib.rathaus = mergeColoredParts([
    { type: 'box', w: 11.4, h: 6.6, d: 13.8, y: 3.3, color: 0xeadbc4 },
    { type: 'box', w: 11.9, h: 0.6, d: 14.3, y: 0.3, color: 0x9c8e7c },
    { type: 'box', w: 11.8, h: 0.5, d: 14.2, y: 6.75, color: 0xcbbba0 },
    { type: 'box', w: 10.6, h: 1.4, d: 12.6, y: 7.6, color: 0x475569 },
    // East entrance facing Marktplatz
    { type: 'box', w: 1.2, h: 5.8, d: 6.4, x: 5.9, y: 2.9, color: 0xf4ead8 },
    { type: 'cone', r: 2.6, h: 1.8, x: 5.85, y: 7.65, ry: Math.PI / 4, seg: 4, color: 0xb8463e },
    // Clock Tower
    { type: 'box', w: 3.2, h: 6.2, d: 3.2, x: 2.8, y: 10.8, color: 0xeadbc4 },
    { type: 'box', w: 1.4, h: 1.4, d: 0.16, x: 2.8, y: 12.0, z: 1.62, color: 0xfef9e7 },
    { type: 'box', w: 0.16, h: 1.4, d: 1.4, x: 4.42, y: 12.0, z: 0, color: 0xfef9e7 },
    { type: 'cone', r: 2.35, h: 3.2, x: 2.8, y: 15.4, ry: Math.PI / 4, seg: 4, color: 0x2d6a4f },
  ]);

  // 4. Evangelische Stadtkirche (Tier 4)
  lib.stadtkirche = mergeColoredParts([
    { type: 'box', w: 11.6, h: 6.8, d: 14.2, y: 3.4, color: 0xf0e6d2 },
    { type: 'box', w: 12.0, h: 0.6, d: 14.6, y: 0.3, color: 0x9b9284 },
    { type: 'box', w: 10.2, h: 1.6, d: 13.0, y: 7.6, color: 0x3f4a5a },
    // Columned portico facing Marktplatz (-x)
    { type: 'box', w: 2.6, h: 0.7, d: 7.4, x: -6.8, y: 0.35, color: 0xd4c7b0 },
    { type: 'cyl', r: 0.38, h: 5.6, x: -7.5, y: 3.4, z: -2.6, seg: 8, color: 0xfaf4e8 },
    { type: 'cyl', r: 0.38, h: 5.6, x: -7.5, y: 3.4, z: -0.9, seg: 8, color: 0xfaf4e8 },
    { type: 'cyl', r: 0.38, h: 5.6, x: -7.5, y: 3.4, z: 0.9, seg: 8, color: 0xfaf4e8 },
    { type: 'cyl', r: 0.38, h: 5.6, x: -7.5, y: 3.4, z: 2.6, seg: 8, color: 0xfaf4e8 },
    { type: 'box', w: 2.6, h: 1.2, d: 7.6, x: -6.8, y: 6.7, color: 0xe6d9c2 },
    // Tall spire tower
    { type: 'box', w: 3.6, h: 8.6, d: 3.6, x: 2.2, y: 11.4, color: 0xf0e6d2 },
    { type: 'cone', r: 2.4, h: 5.8, x: 2.2, y: 18.4, ry: Math.PI / 4, seg: 4, color: 0x4b5563 },
  ]);

  // 5. Ettlinger Tor (Tier 4, curved glass & terracotta shopping complex)
  lib.ettlingerTor = mergeColoredParts([
    { type: 'box', w: 16.5, h: 6.4, d: 10.6, y: 3.2, color: 0xd97a54 },
    { type: 'cyl', r: 5.4, h: 6.5, x: -7.2, y: 3.25, seg: 14, color: 0x38bdf8 },
    { type: 'box', w: 14.5, h: 4.2, d: 10.9, y: 3.2, color: 0x60a5fa },
    { type: 'box', w: 16.9, h: 0.65, d: 11.0, y: 6.65, color: 0xf1f5f9 },
    { type: 'cyl', r: 5.7, h: 0.65, x: -7.2, y: 6.65, seg: 14, color: 0xf1f5f9 },
    { type: 'box', w: 12.2, h: 1.2, d: 6.8, y: 7.45, color: 0x94a3b8 },
    { type: 'box', w: 5.8, h: 0.9, d: 0.25, x: -1.5, y: 5.4, z: -5.52, color: 0xe53935 },
  ]);

  // 6. ZKM (Tier 5, long gray industrial Hallenbau + red media cube)
  lib.zkm = mergeColoredParts([
    { type: 'box', w: 30, h: 7.8, d: 11.2, y: 3.9, color: 0x8b939e },
    { type: 'box', w: 30.4, h: 0.85, d: 11.6, y: 0.42, color: 0x525a66 },
    // Glass atrium band
    { type: 'box', w: 28.4, h: 2.3, d: 11.45, y: 4.5, color: 0x334155 },
    { type: 'box', w: 28.4, h: 1.4, d: 11.45, y: 1.9, color: 0x475569 },
    // Industrial sawtooth roof bays
    { type: 'box', w: 3.6, h: 1.6, d: 9.8, x: -11, y: 8.6, rz: 0.16, color: 0xa1a9b4 },
    { type: 'box', w: 3.6, h: 1.6, d: 9.8, x: -6, y: 8.6, rz: 0.16, color: 0xa1a9b4 },
    { type: 'box', w: 3.6, h: 1.6, d: 9.8, x: -1, y: 8.6, rz: 0.16, color: 0xa1a9b4 },
    { type: 'box', w: 3.6, h: 1.6, d: 9.8, x: 4, y: 8.6, rz: 0.16, color: 0xa1a9b4 },
    { type: 'box', w: 3.6, h: 1.6, d: 9.8, x: 9, y: 8.6, rz: 0.16, color: 0xa1a9b4 },
    // Iconic red entrance cube
    { type: 'box', w: 5.4, h: 5.8, d: 4.2, x: 10.2, y: 3.1, z: -6.2, color: 0xd92626 },
    { type: 'box', w: 4.2, h: 3.2, d: 4.4, x: 10.2, y: 3.1, z: -6.2, color: 0x1e293b },
  ]);

  // 7. Schloss Karlsruhe (Tier 5, yellow Baroque palace + angled wings + octagonal Schlossturm)
  lib.schloss = mergeColoredParts([
    // Central main corps de logis
    { type: 'box', w: 20, h: 7.4, d: 7.8, y: 3.7, color: 0xf4cf57 },
    { type: 'box', w: 20.4, h: 0.85, d: 8.2, y: 0.42, color: 0xd8ccb2 },
    { type: 'box', w: 20.4, h: 0.45, d: 8.2, y: 7.5, color: 0xe6dac1 },
    { type: 'box', w: 19.2, h: 1.9, d: 6.4, y: 8.5, color: 0x3b4252 },
    // Central front projection
    { type: 'box', w: 6.6, h: 8.2, d: 8.8, y: 4.1, color: 0xf8d96e },
    // Angled Baroque side wings opening toward the fan (south = +z)
    { type: 'box', w: 14.5, h: 6.0, d: 5.4, x: -13.2, y: 3.0, z: 5.8, ry: -0.78, color: 0xf4cf57 },
    { type: 'box', w: 14.0, h: 1.5, d: 4.6, x: -13.2, y: 6.65, z: 5.8, ry: -0.78, color: 0x3b4252 },
    { type: 'box', w: 14.5, h: 6.0, d: 5.4, x: 13.2, y: 3.0, z: 5.8, ry: 0.78, color: 0xf4cf57 },
    { type: 'box', w: 14.0, h: 1.5, d: 4.6, x: 13.2, y: 6.65, z: 5.8, ry: 0.78, color: 0x3b4252 },
    // End pavilions
    { type: 'box', w: 5.2, h: 6.8, d: 5.8, x: -18.2, y: 3.4, z: 10.6, ry: -0.78, color: 0xf8d96e },
    { type: 'cone', r: 3.8, h: 2.6, x: -18.2, y: 8.1, z: 10.6, ry: -0.39, seg: 4, color: 0x3b4252 },
    { type: 'box', w: 5.2, h: 6.8, d: 5.8, x: 18.2, y: 3.4, z: 10.6, ry: 0.78, color: 0xf8d96e },
    { type: 'cone', r: 3.8, h: 2.6, x: 18.2, y: 8.1, z: 10.6, ry: 0.39, seg: 4, color: 0x3b4252 },
    // Windows band along main facade
    { type: 'box', w: 18.2, h: 1.4, d: 0.18, y: 5.2, z: 3.95, color: 0x334155 },
    { type: 'box', w: 18.2, h: 1.4, d: 0.18, y: 2.4, z: 3.95, color: 0x334155 },
    { type: 'box', w: 18.2, h: 1.4, d: 0.18, y: 5.2, z: -3.95, color: 0x334155 },
    // Octagonal Schlossturm behind center
    { type: 'cyl', r: 3.2, h: 14.5, y: 12.2, z: -1.8, seg: 8, color: 0xf4cf57 },
    { type: 'cyl', r: 3.55, h: 0.7, y: 17.6, z: -1.8, seg: 8, color: 0xe6dac1 },
    { type: 'cyl', rt: 2.0, rb: 3.1, h: 3.2, y: 20.6, z: -1.8, seg: 8, color: 0x8f3a2e },
    { type: 'cone', r: 1.9, h: 4.4, y: 24.4, z: -1.8, seg: 8, color: 0x3b4252 },
    { type: 'sphere', r: 0.55, y: 26.8, z: -1.8, seg: 8, vseg: 6, color: 0xf6c431 },
  ]);

  cachedPropGeometries = lib;
  return lib;
}

// ---------- Ground Layer Construction ----------
function buildGroundLayer(group) {
  const groundParts = [];

  const addGroundMesh = (geo, mat, x, y, z, rx = -Math.PI / 2, ry = 0, rz = 0, receiveShadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.renderOrder = 2;
    m.receiveShadow = receiveShadow;
    group.add(m);
    groundParts.push(m);
    return m;
  };

  // Base city lawn & outer surround skirt
  const outerGrassMat = makeGroundMaterial(0x74a85a, 0.96);
  addGroundMesh(new THREE.PlaneGeometry(380, 380), outerGrassMat, 0, -0.02, 0);

  // Subtle paved inner city floor
  const cityBaseMat = makeGroundMaterial(0xc8c3b8, 0.94);
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE), cityBaseMat, 0, 0.0, 0);

  // Schlossgarten (lush park north of Schloss & flanking wings)
  const parkMat = makeGroundMaterial(0x64a34b, 0.95);
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 62), parkMat, 0, 0.015, -79);
  addGroundMesh(new THREE.CircleGeometry(52, 36, 0, Math.PI), parkMat, 0, 0.015, -48);

  // Schlossgarten curved paths
  const gravelMat = makeGroundMaterial(0xdfd3bc, 0.92);
  addGroundMesh(new THREE.RingGeometry(24, 27, 32, 1, 0, Math.PI), gravelMat, 0, 0.025, -58);
  addGroundMesh(new THREE.PlaneGeometry(4.5, 42), gravelMat, 0, 0.025, -88);
  addGroundMesh(new THREE.PlaneGeometry(140, 3.2), gravelMat, 0, 0.025, -78);

  // Schlossgarten decorative pond
  const pondBorderMat = makeGroundMaterial(0xbfb5a2, 0.9);
  const pondMat = makeGroundMaterial(0x38a3c7, 0.25, 0.15);
  addGroundMesh(new THREE.CircleGeometry(10.5, 24), pondBorderMat, -38, 0.024, -84);
  addGroundMesh(new THREE.CircleGeometry(9.2, 24), pondMat, -38, 0.032, -84, -Math.PI / 2, 0, 0, false);

  // Schlossplatz (bright sandstone semicircle south of Schloss)
  const sandstoneMat = makeGroundMaterial(0xe3d4b8, 0.9);
  addGroundMesh(new THREE.CircleGeometry(28, 36, Math.PI, Math.PI), sandstoneMat, FAN_PIVOT_X, 0.026, FAN_PIVOT_Z);

  // Marktplatz (distinct paved square with subtle diamond motif)
  const plazaMat = makeGroundMaterial(0xd8cbb4, 0.88);
  addGroundMesh(new THREE.PlaneGeometry(44, 30), plazaMat, 0, 0.028, 6);
  const plazaTrimMat = makeGroundMaterial(0xb99d7d, 0.9);
  addGroundMesh(new THREE.PlaneGeometry(18, 22), plazaTrimMat, 0, 0.032, 6);
  addGroundMesh(new THREE.PlaneGeometry(15.5, 19.5), makeGroundMaterial(0xeadfce, 0.88), 0, 0.036, 6);

  // ZKM Forecourt
  addGroundMesh(new THREE.PlaneGeometry(42, 24), makeGroundMaterial(0xb5bcc4, 0.9), -64, 0.026, 62);

  // Asphalt roads (strictly stencil-tested so holes cut straight through roads!)
  const roadMat = makeGroundMaterial(0x3f4652, 0.94);
  const markingMat = makeGroundMaterial(0xeaecef, 0.85);
  const railMat = makeGroundMaterial(0x9aa5b1, 0.4, 0.65);

  // Radial fan streets
  for (let i = 0; i < RADIAL_RAYS.length; i++) {
    const r = RADIAL_RAYS[i];
    const length = 148;
    const midDist = 26 + length / 2;
    const mx = FAN_PIVOT_X + r.dx * midDist;
    const mz = FAN_PIVOT_Z + r.dz * midDist;
    const yaw = Math.atan2(r.dx, r.dz);
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(r.halfWidth * 2, length), roadMat);
    roadMesh.position.set(mx, 0.04, mz);
    roadMesh.rotation.order = 'YXZ';
    roadMesh.rotation.set(-Math.PI / 2, yaw, 0);
    roadMesh.renderOrder = 2;
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // Center dashed stripe for central axis
    if (r.deg === 0) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.45, length), markingMat);
      strip.position.set(mx, 0.046, mz);
      strip.rotation.order = 'YXZ';
      strip.rotation.set(-Math.PI / 2, yaw, 0);
      strip.renderOrder = 2;
      group.add(strip);
    }
  }

  // Zirkel curved ring road
  addGroundMesh(
    new THREE.RingGeometry(ZIRKEL_RADIUS - 2.9, ZIRKEL_RADIUS + 2.9, 44, 1, Math.PI, Math.PI),
    roadMat,
    FAN_PIVOT_X,
    0.042,
    FAN_PIVOT_Z
  );

  // East-West Kaiserstraße
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 10.6), roadMat, 0, 0.045, KAISER_Z);
  // Subtle pedestrian tram zone tint
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 6.2), makeGroundMaterial(0x525a67, 0.92), 0, 0.047, KAISER_Z);
  // Twin KVV Tram rails
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 0.24), railMat, 0, 0.052, KAISER_Z - 1.9);
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 0.24), railMat, 0, 0.052, KAISER_Z - 1.0);
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 0.24), railMat, 0, 0.052, KAISER_Z + 1.0);
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 0.24), railMat, 0, 0.052, KAISER_Z + 1.9);

  // Kriegsstraße (East-West south)
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 8.0), roadMat, 0, 0.044, KRIEGS_Z);
  addGroundMesh(new THREE.PlaneGeometry(ARENA_SIZE, 0.3), markingMat, 0, 0.048, KRIEGS_Z);

  // Outer Ring roads
  addGroundMesh(new THREE.PlaneGeometry(180, 6.2), roadMat, 0, 0.043, OUTER_RING_Z);
  addGroundMesh(new THREE.PlaneGeometry(6.2, 114), roadMat, -OUTER_RING_X, 0.043, 30);
  addGroundMesh(new THREE.PlaneGeometry(6.2, 114), roadMat, OUTER_RING_X, 0.043, 30);

  // Low outer arena curb walls so boundaries feel intentional
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.88 });
  const curbN = new THREE.Mesh(new THREE.BoxGeometry(ARENA_SIZE + 4, 1.8, 2), wallMat);
  curbN.position.set(0, 0.9, -ARENA_HALF - 1);
  const curbS = curbN.clone();
  curbS.position.set(0, 0.9, ARENA_HALF + 1);
  const curbW = new THREE.Mesh(new THREE.BoxGeometry(2, 1.8, ARENA_SIZE + 4), wallMat);
  curbW.position.set(-ARENA_HALF - 1, 0.9, 0);
  const curbE = curbW.clone();
  curbE.position.set(ARENA_HALF + 1, 0.9, 0);
  group.add(curbN, curbS, curbW, curbE);

  return groundParts;
}

// ---------- Build Complete Karlsruhe Map ----------
export function buildKarlsruheMap(scene) {
  const lib = buildGeometryLibrary();
  const mat = getSharedPropMaterial();
  const rng = createRng(76133);

  const groundGroup = new THREE.Group();
  const propsGroup = new THREE.Group();
  scene.add(groundGroup);
  scene.add(propsGroup);

  buildGroundLayer(groundGroup);

  const grid = new SpatialGrid(-114, 114, 12);
  const props = [];
  const landmarks = [];
  const movers = [];
  const placedCircles = [];

  const registerProp = (cfg) => {
    const mesh = new THREE.Mesh(cfg.geometry, mat);
    mesh.position.set(cfg.x, cfg.y ?? 0, cfg.z);
    mesh.rotation.y = cfg.ry ?? 0;
    if (cfg.scale && cfg.scale !== 1) mesh.scale.setScalar(cfg.scale);
    mesh.castShadow = cfg.tier >= 2;
    mesh.receiveShadow = false;
    mesh.renderOrder = 5;
    propsGroup.add(mesh);

    const prop = {
      id: props.length,
      mesh,
      type: cfg.type,
      name: cfg.name ?? cfg.type,
      tier: cfg.tier,
      isLandmark: Boolean(cfg.isLandmark),
      x: cfg.x,
      y: cfg.y ?? 0,
      z: cfg.z,
      homeX: cfg.x,
      homeZ: cfg.z,
      homeRy: cfg.ry ?? 0,
      swallowRadius: cfg.swallowRadius,
      height: cfg.height ?? 2,
      points: cfg.points,
      mass: cfg.mass,
      state: 'standing', // 'standing' | 'falling' | 'swallowed'
      swallowedBy: null,
      fallHole: null,
      vy: 0,
      scored: false,
      tiltAxisX: 0,
      tiltAxisZ: 1,
      tiltAngle: 0,
      gridIndex: -1,
      mover: cfg.mover ?? null,
    };

    props.push(prop);
    grid.insert(prop);
    if (prop.isLandmark) landmarks.push(prop);
    if (prop.mover) movers.push(prop);
    if (cfg.footprint) {
      placedCircles.push({ x: cfg.x, z: cfg.z, r: cfg.footprint });
    }
    return prop;
  };

  const canPlace = (x, z, r, allowRoad = false) => {
    if (Math.abs(x) > ARENA_HALF - 4 || Math.abs(z) > ARENA_HALF - 4) return false;
    if (!allowRoad && isOnRoad(x, z, r * 0.65)) return false;
    if (isInLandmarkZone(x, z, r * 0.45)) return false;
    for (let i = 0; i < placedCircles.length; i++) {
      const c = placedCircles[i];
      const dx = x - c.x;
      const dz = z - c.z;
      const minD = r + c.r;
      if (dx * dx + dz * dz < minD * minD) return false;
    }
    return true;
  };

  // ---------- 1. Landmarks (7 total) ----------
  registerProp({
    type: 'marktbrunnen',
    name: 'Marktbrunnen',
    tier: 3,
    isLandmark: true,
    geometry: lib.marktbrunnen,
    x: 0,
    z: 14,
    swallowRadius: 3.5,
    height: 4.2,
    points: 350,
    mass: 42,
    footprint: 4.2,
  });

  registerProp({
    type: 'pyramide',
    name: 'Karlsruher Pyramide',
    tier: 3,
    isLandmark: true,
    geometry: lib.pyramide,
    x: 0,
    z: 3,
    swallowRadius: 4.6,
    height: 8.6,
    points: 500,
    mass: 65,
    footprint: 5.4,
  });

  registerProp({
    type: 'rathaus',
    name: 'Rathaus',
    tier: 4,
    isLandmark: true,
    geometry: lib.rathaus,
    x: -21,
    z: 4,
    swallowRadius: 8.0,
    height: 17.0,
    points: 900,
    mass: 155,
    footprint: 9.2,
  });

  registerProp({
    type: 'stadtkirche',
    name: 'Evangelische Stadtkirche',
    tier: 4,
    isLandmark: true,
    geometry: lib.stadtkirche,
    x: 21,
    z: 4,
    swallowRadius: 8.2,
    height: 21.0,
    points: 950,
    mass: 165,
    footprint: 9.4,
  });

  registerProp({
    type: 'ettlinger_tor',
    name: 'Ettlinger Tor',
    tier: 4,
    isLandmark: true,
    geometry: lib.ettlingerTor,
    x: 22,
    z: 54,
    swallowRadius: 8.8,
    height: 8.5,
    points: 1100,
    mass: 190,
    footprint: 10.6,
  });

  registerProp({
    type: 'zkm',
    name: 'ZKM',
    tier: 5,
    isLandmark: true,
    geometry: lib.zkm,
    x: -64,
    z: 62,
    swallowRadius: 11.5,
    height: 9.8,
    points: 1800,
    mass: 360,
    footprint: 16.5,
  });

  registerProp({
    type: 'schloss',
    name: 'Schloss Karlsruhe',
    tier: 5,
    isLandmark: true,
    geometry: lib.schloss,
    x: 0,
    z: -60,
    swallowRadius: 14.2,
    height: 27.0,
    points: 2500,
    mass: 520,
    footprint: 21.0,
  });

  // ---------- 2. Moving KVV Trams along Kaiserstraße (4 Trams) ----------
  const tramConfigs = [
    { x: -75, z: KAISER_Z - 1.45, dir: 1, speed: 12.5 },
    { x: 25, z: KAISER_Z - 1.45, dir: 1, speed: 12.5 },
    { x: 78, z: KAISER_Z + 1.45, dir: -1, speed: 11.8 },
    { x: -20, z: KAISER_Z + 1.45, dir: -1, speed: 11.8 },
  ];
  tramConfigs.forEach((tc) => {
    registerProp({
      type: 'tram',
      name: 'KVV-Straßenbahn',
      tier: 3,
      geometry: lib.kvvTram,
      x: tc.x,
      z: tc.z,
      ry: tc.dir > 0 ? Math.PI / 2 : -Math.PI / 2,
      swallowRadius: 3.75,
      height: 3.6,
      points: 220,
      mass: 38,
      mover: {
        kind: 'lineX',
        dir: tc.dir,
        speed: tc.speed,
        minX: -102,
        maxX: 102,
      },
    });
  });

  // ---------- 3. Moving Cars on Kriegsstraße & Outer Ring Roads ----------
  const spawnRingCar = (x, z, kind, dir, speed, ry) => {
    registerProp({
      type: 'car',
      name: 'Auto',
      tier: 2,
      geometry: lib.cars[Math.floor(rng() * lib.cars.length)],
      x,
      z,
      ry,
      swallowRadius: 2.05,
      height: 1.5,
      points: 65,
      mass: 9.5,
      mover: { kind, dir, speed, min: -98, max: 98 },
    });
  };
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    spawnRingCar(
      -85 + i * 32,
      KRIEGS_Z + (dir > 0 ? -1.9 : 1.9),
      'lineX',
      dir,
      10 + rng() * 4,
      dir > 0 ? Math.PI / 2 : -Math.PI / 2
    );
  }
  for (let i = 0; i < 4; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    spawnRingCar(
      -70 + i * 44,
      OUTER_RING_Z + (dir > 0 ? -1.5 : 1.5),
      'lineX',
      dir,
      9 + rng() * 4,
      dir > 0 ? Math.PI / 2 : -Math.PI / 2
    );
  }
  for (let i = 0; i < 4; i++) {
    const side = i < 2 ? -OUTER_RING_X : OUTER_RING_X;
    const dir = i % 2 === 0 ? 1 : -1;
    registerProp({
      type: 'car',
      name: 'Auto',
      tier: 2,
      geometry: lib.cars[Math.floor(rng() * lib.cars.length)],
      x: side + (dir > 0 ? -1.5 : 1.5),
      z: -10 + (i % 2) * 56,
      ry: dir > 0 ? 0 : Math.PI,
      swallowRadius: 2.05,
      height: 1.5,
      points: 65,
      mass: 9.5,
      mover: { kind: 'lineZ', dir, speed: 9.5 + rng() * 3.5, min: -20, max: 82 },
    });
  }

  // ---------- 4. Tier 4 Large Residential / Commercial Blocks ----------
  for (let attempt = 0; attempt < 260 && props.length < 48; attempt++) {
    const x = (rng() - 0.5) * 196;
    const z = -6 + rng() * 102;
    if (canPlace(x, z, 6.9, false)) {
      registerProp({
        type: 'big_block',
        name: 'Wohnhaus',
        tier: 4,
        geometry: lib.bigBlocks[Math.floor(rng() * lib.bigBlocks.length)],
        x,
        z,
        ry: Math.floor(rng() * 4) * (Math.PI / 2),
        swallowRadius: 6.4 + rng() * 0.9,
        height: 9.2,
        points: 420,
        mass: 98,
        footprint: 6.9,
      });
    }
  }

  // ---------- 5. Tier 3 Small Townhouses in Fan Blocks ----------
  for (let attempt = 0; attempt < 360 && props.length < 105; attempt++) {
    const x = (rng() - 0.5) * 198;
    const z = -34 + rng() * 130;
    if (canPlace(x, z, 4.4, false)) {
      // Point toward fan center subtly for authentic Karlsruhe block feel
      const ry = Math.atan2(FAN_PIVOT_X - x, FAN_PIVOT_Z - z) + (Math.floor(rng() * 4) * Math.PI) / 2;
      registerProp({
        type: 'small_house',
        name: 'Stadthaus',
        tier: 3,
        geometry: lib.smallHouses[Math.floor(rng() * lib.smallHouses.length)],
        x,
        z,
        ry,
        swallowRadius: 3.9 + rng() * 0.65,
        height: 7.0,
        points: 185,
        mass: 31,
        footprint: 4.5,
      });
    }
  }

  // ---------- 6. Market Stalls on Marktplatz & Schlossplatz ----------
  const stallSpots = [
    [-8.5, 0], [-8.5, 5], [-8.5, 10], [-8.5, 15],
    [8.5, 0], [8.5, 5], [8.5, 10], [8.5, 15],
    [-12, -38], [-6, -37], [6, -37], [12, -38],
  ];
  stallSpots.forEach(([sx, sz]) => {
    registerProp({
      type: 'stall',
      name: 'Marktstand',
      tier: 2,
      geometry: lib.stalls[Math.floor(rng() * lib.stalls.length)],
      x: sx,
      z: sz,
      ry: sx < 0 ? Math.PI / 2 : -Math.PI / 2,
      swallowRadius: 2.1,
      height: 2.5,
      points: 75,
      mass: 9,
      footprint: 2.1,
    });
  });

  // Tram Stop Shelters along Kaiserstraße
  [-58, -28, 28, 58].forEach((tx) => {
    registerProp({
      type: 'tram_stop',
      name: 'KVV-Haltestelle',
      tier: 2,
      geometry: lib.tramStop,
      x: tx,
      z: KAISER_Z - 5.9,
      ry: 0,
      swallowRadius: 2.35,
      height: 3.1,
      points: 85,
      mass: 11,
      footprint: 2.4,
    });
    registerProp({
      type: 'tram_stop',
      name: 'KVV-Haltestelle',
      tier: 2,
      geometry: lib.tramStop,
      x: tx,
      z: KAISER_Z + 5.9,
      ry: Math.PI,
      swallowRadius: 2.35,
      height: 3.1,
      points: 85,
      mass: 11,
      footprint: 2.4,
    });
  });

  // ---------- 7. Parked Cars along side areas ----------
  for (let i = 0; i < 48; i++) {
    const x = (rng() - 0.5) * 196;
    const z = -26 + rng() * 124;
    if (canPlace(x, z, 2.0, false)) {
      registerProp({
        type: 'car',
        name: 'Auto',
        tier: 2,
        geometry: lib.cars[Math.floor(rng() * lib.cars.length)],
        x,
        z,
        ry: rng() * Math.PI * 2,
        swallowRadius: 2.0,
        height: 1.5,
        points: 60,
        mass: 9,
        footprint: 2.0,
      });
    }
  }

  // ---------- 8. Trees (Schlossgarten dense + city avenues) ----------
  let treeCount = 0;
  // Dense Schlossgarten forest behind and beside Schloss
  for (let attempt = 0; attempt < 420 && treeCount < 115; attempt++) {
    const x = (rng() - 0.5) * 204;
    const z = -104 + rng() * 54;
    if (Math.hypot(x, z - -60) < 23) continue;
    if (Math.hypot(x - -38, z - -84) < 11.2) continue;
    if (Math.abs(x) < 4.5 && z < -68) continue; // Keep central garden axis open
    if (canPlace(x, z, 1.9, false)) {
      const isPine = rng() < 0.34;
      registerProp({
        type: 'tree',
        name: 'Baum',
        tier: 2,
        geometry: isPine ? lib.treePine : lib.treeRound,
        x,
        z,
        ry: rng() * Math.PI * 2,
        scale: 0.85 + rng() * 0.45,
        swallowRadius: 2.05,
        height: isPine ? 5.6 : 4.4,
        points: 58,
        mass: 8,
        footprint: 1.9,
      });
      treeCount++;
    }
  }
  // City trees
  for (let attempt = 0; attempt < 260 && treeCount < 190; attempt++) {
    const x = (rng() - 0.5) * 200;
    const z = -42 + rng() * 140;
    if (canPlace(x, z, 1.9, false)) {
      const isPine = rng() < 0.25;
      registerProp({
        type: 'tree',
        name: 'Baum',
        tier: 2,
        geometry: isPine ? lib.treePine : lib.treeRound,
        x,
        z,
        ry: rng() * Math.PI * 2,
        scale: 0.82 + rng() * 0.4,
        swallowRadius: 2.0,
        height: isPine ? 5.6 : 4.4,
        points: 55,
        mass: 7.5,
        footprint: 1.9,
      });
      treeCount++;
    }
  }

  // ---------- 9. Tier 1 Street Clutter (dense starter food everywhere!) ----------
  // Street lamps along Kaiserstraße & Karl-Friedrich-Straße
  for (let x = -96; x <= 96; x += 16) {
    if (Math.abs(x) < 6) continue;
    registerProp({ type: 'lamp', name: 'Laterne', tier: 1, geometry: lib.lamp, x, z: KAISER_Z - 5.4, ry: Math.PI / 2, swallowRadius: 0.72, height: 3.2, points: 18, mass: 2.0 });
    registerProp({ type: 'lamp', name: 'Laterne', tier: 1, geometry: lib.lamp, x, z: KAISER_Z + 5.4, ry: -Math.PI / 2, swallowRadius: 0.72, height: 3.2, points: 18, mass: 2.0 });
  }
  for (let z = -34; z <= 94; z += 14) {
    if (Math.abs(z - KAISER_Z) < 6 || (z > -4 && z < 20)) continue;
    registerProp({ type: 'lamp', name: 'Laterne', tier: 1, geometry: lib.lamp, x: -5.8, z, ry: 0, swallowRadius: 0.72, height: 3.2, points: 18, mass: 2.0 });
    registerProp({ type: 'lamp', name: 'Laterne', tier: 1, geometry: lib.lamp, x: 5.8, z, ry: Math.PI, swallowRadius: 0.72, height: 3.2, points: 18, mass: 2.0 });
  }

  // Bollards framing Marktplatz & Schlossplatz
  for (let x = -16; x <= 16; x += 4) {
    registerProp({ type: 'bollard', name: 'Poller', tier: 1, geometry: lib.bollard, x, z: 20.5, swallowRadius: 0.45, height: 0.9, points: 10, mass: 1.5 });
    registerProp({ type: 'bollard', name: 'Poller', tier: 1, geometry: lib.bollard, x, z: -5.5, swallowRadius: 0.45, height: 0.9, points: 10, mass: 1.5 });
  }
  for (let a = -0.9; a <= 0.9; a += 0.22) {
    const bx = Math.sin(a) * 26.5;
    const bz = FAN_PIVOT_Z + Math.cos(a) * 26.5;
    registerProp({ type: 'bollard', name: 'Poller', tier: 1, geometry: lib.bollard, x: bx, z: bz, swallowRadius: 0.45, height: 0.9, points: 10, mass: 1.5 });
  }

  // Scatter bollards, benches, trash cans, e-scooters, bikes, bushes densely across the arena
  const tier1Specs = [
    { type: 'bollard', name: 'Poller', geo: () => lib.bollard, sr: 0.45, h: 0.9, pts: 10, mass: 1.5 },
    { type: 'bench', name: 'Parkbank', geo: () => lib.bench, sr: 0.92, h: 0.9, pts: 22, mass: 2.4 },
    { type: 'trashcan', name: 'Mülltonne', geo: () => lib.trashcan, sr: 0.56, h: 0.95, pts: 14, mass: 1.7 },
    { type: 'escooter', name: 'E-Scooter', geo: () => lib.escooter, sr: 0.66, h: 1.05, pts: 18, mass: 2.0 },
    { type: 'bike', name: 'Fahrrad', geo: () => lib.bike, sr: 0.72, h: 0.95, pts: 18, mass: 2.1 },
    { type: 'bush', name: 'Busch', geo: () => lib.bush, sr: 0.85, h: 0.95, pts: 20, mass: 2.3 },
  ];

  // Fill around hotspots and across whole arena
  for (let i = 0; i < 310; i++) {
    let x, z;
    if (i < 130) {
      const hs = KARLSRUHE_HOTSPOTS[i % KARLSRUHE_HOTSPOTS.length];
      x = hs.x + (rng() - 0.5) * 32;
      z = hs.z + (rng() - 0.5) * 28;
    } else {
      x = (rng() - 0.5) * 204;
      z = (rng() - 0.5) * 204;
    }
    if (Math.abs(x) > ARENA_HALF - 3 || Math.abs(z) > ARENA_HALF - 3) continue;
    if (isInLandmarkZone(x, z, 0.5)) continue;
    // Allow small clutter on sidewalks & open plazas, avoid center of tram tracks
    if (Math.abs(z - KAISER_Z) < 2.8) continue;

    const spec = tier1Specs[Math.floor(rng() * tier1Specs.length)];
    // Skip bushes on asphalt roads
    if (spec.type === 'bush' && isOnRoad(x, z, 0.2)) continue;
    registerProp({
      type: spec.type,
      name: spec.name,
      tier: 1,
      geometry: spec.geo(),
      x,
      z,
      ry: rng() * Math.PI * 2,
      swallowRadius: spec.sr,
      height: spec.h,
      points: spec.pts,
      mass: spec.mass,
    });
  }

  // ---------- 10. Pedestrians (some strolling!) ----------
  for (let i = 0; i < 95; i++) {
    const hs = KARLSRUHE_HOTSPOTS[i % KARLSRUHE_HOTSPOTS.length];
    const x = hs.x + (rng() - 0.5) * 36;
    const z = hs.z + (rng() - 0.5) * 32;
    if (Math.abs(x) > ARENA_HALF - 5 || Math.abs(z) > ARENA_HALF - 5) continue;
    if (isInLandmarkZone(x, z, -1.5)) continue;
    if (Math.abs(z - KAISER_Z) < 2.6) continue;
    const angle = rng() * Math.PI * 2;
    const isStroller = rng() < 0.72;
    registerProp({
      type: 'pedestrian',
      name: 'Fußgänger',
      tier: 1,
      geometry: lib.pedestrians[Math.floor(rng() * lib.pedestrians.length)],
      x,
      z,
      ry: angle,
      swallowRadius: 0.52,
      height: 1.45,
      points: 24,
      mass: 2.3,
      mover: isStroller
        ? {
            kind: 'wander',
            vx: Math.sin(angle) * (1.8 + rng() * 1.4),
            vz: Math.cos(angle) * (1.8 + rng() * 1.4),
            turnTimer: 1.5 + rng() * 3.5,
          }
        : null,
    });
  }

  // Update moving trams, cars, and strolling pedestrians
  function updateMovers(dt) {
    for (let i = 0; i < movers.length; i++) {
      const p = movers[i];
      if (p.state !== 'standing') continue;
      const m = p.mover;
      if (m.kind === 'lineX') {
        p.x += m.dir * m.speed * dt;
        const limitMax = m.maxX ?? m.max;
        const limitMin = m.minX ?? m.min;
        if (p.x > limitMax) {
          p.x = limitMin;
        } else if (p.x < limitMin) {
          p.x = limitMax;
        }
        p.mesh.position.x = p.x;
        grid.update(p);
      } else if (m.kind === 'lineZ') {
        p.z += m.dir * m.speed * dt;
        if (p.z > m.max) {
          p.z = m.min;
        } else if (p.z < m.min) {
          p.z = m.max;
        }
        p.mesh.position.z = p.z;
        grid.update(p);
      } else if (m.kind === 'wander') {
        m.turnTimer -= dt;
        if (m.turnTimer <= 0) {
          const speed = Math.hypot(m.vx, m.vz);
          const ang = Math.random() * Math.PI * 2;
          m.vx = Math.sin(ang) * speed;
          m.vz = Math.cos(ang) * speed;
          m.turnTimer = 2 + Math.random() * 3.5;
        }
        const nx = p.x + m.vx * dt;
        const nz = p.z + m.vz * dt;
        if (Math.abs(nx) > ARENA_HALF - 6 || Math.abs(nz) > ARENA_HALF - 6) {
          m.vx = -m.vx;
          m.vz = -m.vz;
        } else {
          p.x = nx;
          p.z = nz;
        }
        p.mesh.position.x = p.x;
        p.mesh.position.z = p.z;
        p.mesh.rotation.y = Math.atan2(m.vx, m.vz);
        grid.update(p);
      }
    }
  }

  function reset() {
    grid.clear();
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      p.state = 'standing';
      p.swallowedBy = null;
      p.fallHole = null;
      p.vy = 0;
      p.scored = false;
      p.tiltAngle = 0;
      p.x = p.homeX;
      p.y = 0;
      p.z = p.homeZ;
      p.mesh.visible = true;
      p.mesh.castShadow = p.tier >= 2;
      p.mesh.position.set(p.homeX, 0, p.homeZ);
      p.mesh.rotation.set(0, p.homeRy, 0);
      grid.insert(p);
    }
  }

  return {
    groundGroup,
    propsGroup,
    grid,
    props,
    landmarks,
    totalProps: props.length,
    updateMovers,
    reset,
    isOnRoad,
  };
}
