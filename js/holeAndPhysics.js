import * as THREE from 'three';
import { ARENA_HALF } from './mapKarlsruhe.js';

export const R_START = 1.65;
export const MAX_RADIUS = 22.0;
export const LEVEL_THRESHOLDS = [1.65, 2.35, 4.05, 6.85, 12.2, MAX_RADIUS];

export const HOLE_COLORS = [
  { id: 'cyan', label: 'Cyan', hex: '#22d3ee', num: 0x22d3ee },
  { id: 'gold', label: 'Baden-Gold', hex: '#f6c431', num: 0xf6c431 },
  { id: 'kvv', label: 'KVV-Rot', hex: '#ef4444', num: 0xef4444 },
  { id: 'emerald', label: 'Schlossgrün', hex: '#10b981', num: 0x10b981 },
  { id: 'violet', label: 'Violett', hex: '#a855f7', num: 0xa855f7 },
  { id: 'orange', label: 'Sandstein', hex: '#f97316', num: 0xf97316 },
];

export function computeTargetRadius(mass) {
  return Math.min(MAX_RADIUS, R_START + 0.22 * Math.pow(Math.max(0, mass), 0.53));
}

export function computeLevelInfo(radius) {
  let level = 1;
  for (let i = 1; i < LEVEL_THRESHOLDS.length - 1; i++) {
    if (radius >= LEVEL_THRESHOLDS[i]) {
      level = i + 1;
    }
  }
  const minR = LEVEL_THRESHOLDS[level - 1];
  const maxR = LEVEL_THRESHOLDS[level] ?? MAX_RADIUS;
  const progress = Math.max(0, Math.min(1, (radius - minR) / Math.max(0.01, maxR - minR)));
  return { level, progress };
}

// ---------- Shared Hole Geometries ----------
let sharedHoleGeos = null;
function getSharedHoleGeos() {
  if (sharedHoleGeos) return sharedHoleGeos;

  const maskDisk = new THREE.CircleGeometry(1, 36);
  maskDisk.rotateX(-Math.PI / 2);

  // Open-ended pit cylinder with vertical dark gradient vertex colors
  const pitWall = new THREE.CylinderGeometry(0.995, 0.88, 14, 32, 4, true);
  pitWall.translate(0, -7, 0);
  const posAttr = pitWall.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const topCol = new THREE.Color(0x23293a);
  const botCol = new THREE.Color(0x05060a);
  const mixCol = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const t = Math.max(0, Math.min(1, -y / 14));
    mixCol.copy(topCol).lerp(botCol, t);
    colors[i * 3] = mixCol.r;
    colors[i * 3 + 1] = mixCol.g;
    colors[i * 3 + 2] = mixCol.b;
  }
  pitWall.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const pitBottom = new THREE.CircleGeometry(0.9, 32);
  pitBottom.rotateX(-Math.PI / 2);
  pitBottom.translate(0, -14, 0);

  const rimOuter = new THREE.RingGeometry(0.97, 1.15, 42);
  rimOuter.rotateX(-Math.PI / 2);

  const rimInner = new THREE.RingGeometry(0.90, 0.99, 42);
  rimInner.rotateX(-Math.PI / 2);

  sharedHoleGeos = { maskDisk, pitWall, pitBottom, rimOuter, rimInner };
  return sharedHoleGeos;
}

// ---------- Nametag Sprite ----------
function createNameSprite(text, hexColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const metrics = ctx.measureText(text);
  const pillW = Math.min(244, Math.max(96, metrics.width + 28));
  const pillX = (256 - pillW) / 2;
  const pillY = 10;
  const pillH = 44;

  ctx.fillStyle = 'rgba(12, 16, 26, 0.72)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 22);
  ctx.fill();

  ctx.lineWidth = 3;
  ctx.strokeStyle = hexColor;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 10;
  return sprite;
}

// ---------- Create a Hole Entity ----------
export function createHoleEntity(scene, { id, name, colorHex, isPlayer = false, profile = null, x = 0, z = 0 }) {
  const geos = getSharedHoleGeos();
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  scene.add(group);

  // Pass 1: Stencil writer (invisible opening disk)
  const maskMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
  });
  const maskMesh = new THREE.Mesh(geos.maskDisk, maskMat);
  maskMesh.position.y = 0.06;
  maskMesh.renderOrder = 1;
  group.add(maskMesh);

  // Pass 3: Dark inner pit cylinder & bottom (only visible where stencil == 1)
  const pitWallMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: true,
    depthTest: true,
    stencilWrite: true,
    stencilWriteMask: 0x00,
    stencilFunc: THREE.EqualStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
  });
  const pitWallMesh = new THREE.Mesh(geos.pitWall, pitWallMat);
  pitWallMesh.renderOrder = 3;
  group.add(pitWallMesh);

  const pitBottomMat = new THREE.MeshBasicMaterial({
    color: 0x040509,
    depthWrite: true,
    depthTest: true,
    stencilWrite: true,
    stencilWriteMask: 0x00,
    stencilFunc: THREE.EqualStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
  });
  const pitBottomMesh = new THREE.Mesh(geos.pitBottom, pitBottomMat);
  pitBottomMesh.renderOrder = 3;
  group.add(pitBottomMesh);

  // Pass 4: Colored rim ring & crisp dark inner lip
  const rimMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    depthTest: true,
  });
  const rimMesh = new THREE.Mesh(geos.rimOuter, rimMat);
  rimMesh.position.y = 0.075;
  rimMesh.renderOrder = 4;
  group.add(rimMesh);

  const innerLipMat = new THREE.MeshBasicMaterial({
    color: 0x0d1018,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    depthTest: true,
  });
  const innerLipMesh = new THREE.Mesh(geos.rimInner, innerLipMat);
  innerLipMesh.position.y = 0.078;
  innerLipMesh.renderOrder = 4;
  group.add(innerLipMesh);

  // Optional nametag for bots
  let nameSprite = null;
  if (!isPlayer) {
    nameSprite = createNameSprite(name, colorHex);
    nameSprite.position.set(0, 1.4, 0);
    group.add(nameSprite);
  }

  const hole = {
    id,
    name,
    colorHex,
    isPlayer,
    profile,
    group,
    maskMesh,
    pitWallMesh,
    pitBottomMesh,
    rimMesh,
    rimMat,
    innerLipMesh,
    nameSprite,
    x,
    z,
    vx: 0,
    vz: 0,
    radius: R_START,
    targetRadius: R_START,
    mass: 0,
    score: 0,
    level: 1,
    alive: true,
    respawnTimer: 0,
    invulnerableTimer: 0,
    eatenByName: '',
    swallowedCount: 0,
    landmarksEaten: [],
    // Bot AI state
    aiState: 'FARM',
    aiTargetX: x,
    aiTargetZ: z,
    aiTimer: 0,
    stuckTimer: 0,
    lastProgressX: x,
    lastProgressZ: z,
    lastProgressR: R_START,
    forceClusterTimer: 0,
  };

  syncHoleVisuals(hole, 0);
  return hole;
}

export function setHoleColor(hole, colorHex) {
  hole.colorHex = colorHex;
  hole.rimMat.color.set(colorHex);
}

export function syncHoleVisuals(hole, elapsedTime) {
  const r = hole.radius;
  hole.group.visible = hole.alive;
  if (!hole.alive) return;

  hole.group.position.set(hole.x, 0, hole.z);
  hole.maskMesh.scale.set(r, 1, r);
  hole.pitWallMesh.scale.set(r, Math.max(1, r * 0.48), r);
  hole.pitBottomMesh.scale.set(r, Math.max(1, r * 0.48), r);
  hole.rimMesh.scale.set(r, 1, r);
  hole.innerLipMesh.scale.set(r, 1, r);

  if (hole.invulnerableTimer > 0) {
    const pulse = 0.45 + 0.5 * Math.sin(elapsedTime * 18);
    hole.rimMat.opacity = pulse;
  } else {
    hole.rimMat.opacity = 0.96;
  }

  if (hole.nameSprite) {
    const labelScale = Math.max(3.6, r * 1.15);
    hole.nameSprite.position.set(0, Math.max(1.2, r * 0.35 + 1.0), -r * 1.15);
    hole.nameSprite.scale.set(labelScale, labelScale * 0.25, 1);
  }
}

export function resetHole(hole, x, z) {
  hole.x = x;
  hole.z = z;
  hole.vx = 0;
  hole.vz = 0;
  hole.radius = R_START;
  hole.targetRadius = R_START;
  hole.mass = 0;
  hole.score = 0;
  hole.level = 1;
  hole.alive = true;
  hole.respawnTimer = 0;
  hole.invulnerableTimer = 0;
  hole.eatenByName = '';
  hole.swallowedCount = 0;
  hole.landmarksEaten.length = 0;
  hole.aiState = 'FARM';
  hole.aiTargetX = x;
  hole.aiTargetZ = z;
  hole.aiTimer = 0;
  hole.stuckTimer = 0;
  hole.lastProgressX = x;
  hole.lastProgressZ = z;
  hole.lastProgressR = R_START;
  hole.forceClusterTimer = 0;
  syncHoleVisuals(hole, 0);
}

// ---------- Safe Respawn Spot Finder ----------
export function findSafeSpawn(holes, excludeHole) {
  let bestX = 0;
  let bestZ = 24;
  let bestScore = -Infinity;

  for (let i = 0; i < 24; i++) {
    const cx = (Math.random() - 0.5) * (ARENA_HALF * 1.65);
    const cz = (Math.random() - 0.5) * (ARENA_HALF * 1.65);
    // Avoid spawning directly inside Schloss core
    if (Math.hypot(cx, cz - -60) < 20) continue;

    let minDangerDist = Infinity;
    for (let j = 0; j < holes.length; j++) {
      const other = holes[j];
      if (!other.alive || other === excludeHole) continue;
      const d = Math.hypot(cx - other.x, cz - other.z) - other.radius;
      if (d < minDangerDist) minDangerDist = d;
    }
    if (minDangerDist > bestScore) {
      bestScore = minDangerDist;
      bestX = cx;
      bestZ = cz;
    }
  }
  return { x: bestX, z: bestZ };
}

// ---------- Particle Pool ----------
export class ParticlePool {
  constructor(scene, count = 120) {
    this.particles = [];
    const geo = new THREE.BoxGeometry(0.45, 0.45, 0.45);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xf6c431 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.particles.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        rotSpeed: 0,
        scaleBase: 1,
      });
    }
    this.cursor = 0;
  }

  emitBurst(x, z, colorHex, count = 12, radius = 1.6, speed = 8, scale = 1.0) {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % this.particles.length;

      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const rOff = radius * (0.75 + Math.random() * 0.35);
      p.active = true;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.45;
      p.vx = Math.cos(angle) * speed * (0.6 + Math.random() * 0.65);
      p.vz = Math.sin(angle) * speed * (0.6 + Math.random() * 0.65);
      p.vy = 5 + Math.random() * 7;
      p.rotSpeed = (Math.random() - 0.5) * 10;
      p.scaleBase = scale * (0.65 + Math.random() * 0.7);

      p.mat.color.set(colorHex);
      p.mesh.position.set(x + Math.cos(angle) * rOff, 0.35, z + Math.sin(angle) * rOff);
      p.mesh.scale.setScalar(p.scaleBase);
      p.mesh.visible = true;
    }
  }

  update(dt) {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 22 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.rotSpeed * dt;
      p.mesh.rotation.y += p.rotSpeed * 0.8 * dt;
      const s = p.scaleBase * (1 - p.life / p.maxLife);
      p.mesh.scale.setScalar(Math.max(0.01, s));
    }
  }

  clear() {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.active = false;
      p.mesh.visible = false;
    }
  }
}

// ---------- Falling Props & Capture Physics ----------
const _queryBuf = [];

export function moveHole(hole, dirX, dirZ, mag, dt) {
  if (!hole.alive) return;
  const baseSpeed = 20.5 + Math.min(6.0, (hole.radius - R_START) * 0.24);
  const speedScale = hole.profile ? hole.profile.speedFactor : 1.0;
  const targetVx = dirX * mag * baseSpeed * speedScale;
  const targetVz = dirZ * mag * baseSpeed * speedScale;

  const accel = Math.min(1, 11 * dt);
  hole.vx += (targetVx - hole.vx) * accel;
  hole.vz += (targetVz - hole.vz) * accel;

  hole.x += hole.vx * dt;
  hole.z += hole.vz * dt;

  const limit = ARENA_HALF - Math.max(1.2, hole.radius * 0.52);
  if (hole.x < -limit) { hole.x = -limit; hole.vx = 0; }
  if (hole.x > limit) { hole.x = limit; hole.vx = 0; }
  if (hole.z < -limit) { hole.z = -limit; hole.vz = 0; }
  if (hole.z > limit) { hole.z = limit; hole.vz = 0; }
}

export function stepHolePhysics({
  holes,
  mapData,
  fallingProps,
  dt,
  elapsedTime,
  mode,
  callbacks,
}) {
  const { grid } = mapData;

  // 1. Update timers & smooth growth
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    if (!h.alive) {
      h.respawnTimer -= dt;
      if (h.respawnTimer <= 0) {
        const spot = findSafeSpawn(holes, h);
        h.x = spot.x;
        h.z = spot.z;
        h.vx = 0;
        h.vz = 0;
        h.alive = true;
        h.invulnerableTimer = 2.5;
        h.respawnTimer = 0;
        h.eatenByName = '';
        callbacks?.onHoleRespawn?.(h);
      }
      continue;
    }

    if (h.invulnerableTimer > 0) {
      h.invulnerableTimer = Math.max(0, h.invulnerableTimer - dt);
    }

    h.targetRadius = computeTargetRadius(h.mass);
    h.radius += (h.targetRadius - h.radius) * Math.min(1, 5.5 * dt);

    const newLevel = computeLevelInfo(h.radius).level;
    if (newLevel > h.level) {
      h.level = newLevel;
      callbacks?.onLevelUp?.(h, newLevel);
    }

    // Check props in reach using SpatialGrid
    const scanR = h.radius + 1.5;
    grid.queryRadius(h.x, h.z, scanR, _queryBuf);
    for (let j = 0; j < _queryBuf.length; j++) {
      const p = _queryBuf[j];
      if (p.state !== 'standing') continue;
      if (p.swallowRadius > h.radius * 0.92) continue;

      const dx = p.x - h.x;
      const dz = p.z - h.z;
      const dist = Math.hypot(dx, dz);
      const captureDist = Math.max(0.75, h.radius * 0.90);
      if (dist <= captureDist) {
        p.state = 'falling';
        p.fallHole = h;
        p.vy = -1.8;
        p.scored = false;
        p.mesh.castShadow = false;
        const len = Math.max(0.01, dist);
        p.tiltAxisX = -dz / len;
        p.tiltAxisZ = dx / len;
        grid.remove(p);
        fallingProps.push(p);
      }
    }
  }

  // 2. Animate falling props & grant score quickly upon sinking
  for (let i = fallingProps.length - 1; i >= 0; i--) {
    const p = fallingProps[i];
    const h = p.fallHole;
    if (!h) {
      p.mesh.visible = false;
      p.state = 'swallowed';
      fallingProps.splice(i, 1);
      continue;
    }

    const pull = Math.min(1, (8.5 + h.radius * 0.5) * dt);
    p.x += (h.x - p.x) * pull;
    p.z += (h.z - p.z) * pull;

    p.vy -= (28 + h.radius * 1.8) * dt;
    p.y += p.vy * dt;

    p.tiltAngle = Math.min(0.65, p.tiltAngle + 2.8 * dt);
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.x = p.tiltAxisX * p.tiltAngle;
    p.mesh.rotation.z = p.tiltAxisZ * p.tiltAngle;

    if (!p.scored && p.y < -0.35) {
      p.scored = true;
      p.swallowedBy = h;
      h.score += p.points;
      h.mass += p.mass;
      h.swallowedCount++;
      if (p.isLandmark) {
        h.landmarksEaten.push(p.name);
      }
      callbacks?.onPropSwallowed?.(h, p);
    }

    const minY = -Math.max(3.5, p.height * 0.95 + 1.2);
    if (p.y <= minY) {
      p.state = 'swallowed';
      p.mesh.visible = false;
      fallingProps.splice(i, 1);
    }
  }

  // 3. Battle PvP hole swallowing
  if (mode === 'battle') {
    for (let i = 0; i < holes.length; i++) {
      const a = holes[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < holes.length; j++) {
        const b = holes[j];
        if (!b.alive) continue;
        const bigger = a.radius >= b.radius ? a : b;
        const smaller = a.radius >= b.radius ? b : a;
        if (smaller.invulnerableTimer > 0) continue;
        if (bigger.radius < smaller.radius * 1.18) continue;

        const dist = Math.hypot(bigger.x - smaller.x, bigger.z - smaller.z);
        if (dist < bigger.radius * 0.72) {
          const bonusPts = 250 + Math.round(smaller.score * 0.25);
          const bonusMass = Math.max(40, smaller.mass * 0.22);
          bigger.score += bonusPts;
          bigger.mass += bonusMass;

          smaller.alive = false;
          smaller.respawnTimer = 3.0;
          smaller.eatenByName = bigger.name;
          smaller.mass = Math.max(0, smaller.mass * 0.75);
          smaller.vx = 0;
          smaller.vz = 0;
          callbacks?.onHoleSwallowed?.(bigger, smaller, bonusPts);
        }
      }
    }
  }

  // 4. Sync visuals
  for (let i = 0; i < holes.length; i++) {
    syncHoleVisuals(holes[i], elapsedTime);
  }
}
