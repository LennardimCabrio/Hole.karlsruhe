import * as THREE from 'three';
import { buildKarlsruheMap } from './mapKarlsruhe.js';
import {
  createHoleEntity,
  setHoleColor,
  resetHole,
  moveHole,
  stepHolePhysics,
  ParticlePool,
  HOLE_COLORS,
} from './holeAndPhysics.js';
import { BOT_CONFIGS, updateBotAI } from './bots.js';
import { createUI } from './ui.js';

// ---------- Renderer & Scene ----------
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  stencil: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bd0f0);
scene.fog = new THREE.Fog(0x9bd0f0, 155, 340);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.5, 520);
camera.position.set(0, 62, 34);
camera.lookAt(0, 0, -28);

// Warm sunny lighting
const hemiLight = new THREE.HemisphereLight(0xdff2ff, 0x5d7a4e, 0.92);
hemiLight.position.set(0, 120, 0);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.38);
sunLight.position.set(78, 122, 64);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 20;
sunLight.shadow.camera.far = 320;
sunLight.shadow.camera.left = -125;
sunLight.shadow.camera.right = 125;
sunLight.shadow.camera.top = 125;
sunLight.shadow.camera.bottom = -125;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// ---------- World & Entities ----------
const mapData = buildKarlsruheMap(scene);
const particles = new ParticlePool(scene, 140);

const player = createHoleEntity(scene, {
  id: 'player',
  name: 'Du',
  colorHex: HOLE_COLORS[0].hex,
  isPlayer: true,
  x: 0,
  z: 24,
});

const bots = BOT_CONFIGS.map((cfg) =>
  createHoleEntity(scene, {
    id: cfg.id,
    name: cfg.name,
    colorHex: cfg.colorHex,
    isPlayer: false,
    profile: cfg.profile,
    x: 0,
    z: 0,
  })
);

const SPAWN_RING = [
  { x: 0, z: 24 },     // Player start near Marktplatz south
  { x: -38, z: -12 },  // Kaiserstraße West
  { x: 38, z: -12 },   // Kaiserstraße Ost
  { x: -46, z: 42 },   // Kriegsstraße West
  { x: 46, z: 42 },    // Kriegsstraße Ost
  { x: -46, z: -48 },  // Schlossgarten West
  { x: 46, z: -48 },   // Schlossgarten Ost
  { x: 0, z: 70 },     // Südstadt
];

// ---------- Game State ----------
let gameState = 'menu'; // 'menu' | 'playing' | 'ended'
let currentMode = 'battle';
let roundDuration = 120;
let timeLeft = 120;
let activeHoles = [player];
let fallingProps = [];
let elapsedTime = 0;
let shakeAmount = 0;
let hudSyncTimer = 0;

// Camera smoothing state
const camLookTarget = new THREE.Vector3(0, 0, -28);
const camPosTarget = new THREE.Vector3(0, 62, 34);
const currentLook = new THREE.Vector3(0, 0, -28);

function resolveBotColors(playerHex) {
  const backupHex = '#0ea5e9';
  for (let i = 0; i < bots.length; i++) {
    const baseHex = BOT_CONFIGS[i].colorHex;
    setHoleColor(bots[i], baseHex.toLowerCase() === playerHex.toLowerCase() ? backupHex : baseHex);
  }
}

function setupRound({ mode, duration, colorHex }) {
  currentMode = mode;
  roundDuration = duration;
  timeLeft = duration;
  setHoleColor(player, colorHex);
  resolveBotColors(colorHex);

  mapData.reset();
  particles.clear();
  fallingProps.length = 0;
  shakeAmount = 0;

  resetHole(player, SPAWN_RING[0].x, SPAWN_RING[0].z);

  if (mode === 'battle') {
    activeHoles = [player, ...bots];
    for (let i = 0; i < bots.length; i++) {
      const sp = SPAWN_RING[(i + 1) % SPAWN_RING.length];
      bots[i].group.visible = true;
      resetHole(bots[i], sp.x, sp.z);
    }
  } else {
    activeHoles = [player];
    for (let i = 0; i < bots.length; i++) {
      bots[i].group.visible = false;
      bots[i].alive = false;
    }
  }

  gameState = 'playing';
  hudSyncTimer = 0;
  ui.showPlayingHUD(mode);
  ui.updateHUD({ mode, timeLeft, player, holes: activeHoles, mapData });
}

function returnToMenu() {
  gameState = 'menu';
  mapData.reset();
  particles.clear();
  fallingProps.length = 0;
  shakeAmount = 0;
  player.group.visible = false;
  bots.forEach((b) => { b.group.visible = false; });
  ui.showStartScreen();
}

const ui = createUI(canvas, {
  onStart: (settings) => setupRound(settings),
  onRestart: (settings) => setupRound(settings),
  onReturnToMenu: () => returnToMenu(),
  onColorPreview: (hex) => {
    setHoleColor(player, hex);
    resolveBotColors(hex);
  },
});

// Hide holes during initial start flyover
player.group.visible = false;
bots.forEach((b) => { b.group.visible = false; });

// ---------- Physics Event Callbacks ----------
const physicsCallbacks = {
  onPropSwallowed(hole, prop) {
    if (prop.isLandmark) {
      particles.emitBurst(hole.x, hole.z, '#f6c431', 26, hole.radius * 0.9, 13, 1.45);
      if (hole.isPlayer) {
        ui.showBanner(`${prop.name.toUpperCase()} VERSCHLUCKT! +${prop.points}`, 'landmark');
        shakeAmount = Math.max(shakeAmount, prop.tier >= 5 ? 2.1 : 1.35);
      } else if (currentMode === 'battle') {
        ui.showBanner(`${hole.name}: ${prop.name}!`, 'landmark');
      }
    } else if (prop.tier >= 4 && hole.isPlayer) {
      particles.emitBurst(hole.x, hole.z, hole.colorHex, 14, hole.radius * 0.85, 9, 1.0);
      shakeAmount = Math.max(shakeAmount, 0.72);
    } else if (prop.tier >= 3 && hole.isPlayer) {
      particles.emitBurst(hole.x, hole.z, hole.colorHex, 8, hole.radius * 0.8, 7, 0.75);
      shakeAmount = Math.max(shakeAmount, 0.35);
    }
  },

  onLevelUp(hole, level) {
    particles.emitBurst(hole.x, hole.z, hole.colorHex, 20, hole.radius * 0.95, 11, 1.15);
    if (hole.isPlayer) {
      ui.showBanner(`STUFE ${level}! GRÖSSERE GEBÄUDE FREIGESCHALTET`, 'levelup');
      shakeAmount = Math.max(shakeAmount, 0.55);
    }
  },

  onHoleSwallowed(bigger, smaller, bonusPts) {
    particles.emitBurst(bigger.x, bigger.z, smaller.colorHex, 26, bigger.radius * 0.9, 14, 1.3);
    if (bigger.isPlayer) {
      ui.showBanner(`${smaller.name} VERSCHLUCKT! +${bonusPts}`, 'pvp');
      shakeAmount = Math.max(shakeAmount, 1.6);
    } else if (smaller.isPlayer) {
      shakeAmount = Math.max(shakeAmount, 1.8);
      ui.updateRespawnOverlay(player);
    }
  },

  onHoleRespawn(hole) {
    particles.emitBurst(hole.x, hole.z, hole.colorHex, 16, hole.radius * 0.8, 9, 0.9);
    if (hole.isPlayer) {
      ui.updateRespawnOverlay(player);
    }
  },
};

// ---------- Resize Handling ----------
function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
}
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));

// ---------- Camera Logic ----------
function updateCamera(dt) {
  if (gameState === 'menu' || gameState === 'ended') {
    // Scenic flyover circling Schloss Karlsruhe, Kaiserstraße & Marktplatz
    const t = elapsedTime * 0.16;
    camPosTarget.set(
      Math.sin(t) * 86,
      54 + Math.sin(t * 1.6) * 7,
      -12 + Math.cos(t) * 68
    );
    camLookTarget.set(Math.sin(t * 0.7) * 14, 2, -26);
    camera.position.lerp(camPosTarget, Math.min(1, 2.5 * dt));
    currentLook.lerp(camLookTarget, Math.min(1, 2.5 * dt));
    camera.lookAt(currentLook);
    return;
  }

  // Gameplay tilted top-down follow camera scaling smoothly with hole radius
  const r = player.radius;
  const zoomFactor = 1 + Math.max(0, r - 1.65) * 0.135;
  const portraitBoost = camera.aspect < 0.85 ? 1.28 : 1.0;
  const height = 27 * zoomFactor * portraitBoost;
  const backZ = 22 * zoomFactor * portraitBoost;

  camPosTarget.set(player.x, height, player.z + backZ);
  camLookTarget.set(player.x, 0, player.z - 2.0);

  const followLerp = Math.min(1, 6.2 * dt);
  camera.position.lerp(camPosTarget, followLerp);
  currentLook.lerp(camLookTarget, Math.min(1, 8.5 * dt));

  if (shakeAmount > 0.01) {
    camera.position.x += (Math.random() - 0.5) * shakeAmount;
    camera.position.y += (Math.random() - 0.5) * shakeAmount * 0.6;
    camera.position.z += (Math.random() - 0.5) * shakeAmount;
    shakeAmount = Math.max(0, shakeAmount - dt * 5.2);
  }

  camera.lookAt(currentLook);
}

// ---------- Main Loop ----------
let lastTimestamp = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = (now - lastTimestamp) / 1000;
  lastTimestamp = now;
  const dt = Math.min(0.05, Math.max(0.001, rawDt));
  elapsedTime += dt;

  // Keep Karlsruhe alive with moving KVV trams, cars & pedestrians at all times
  mapData.updateMovers(dt);

  if (gameState === 'playing') {
    timeLeft = Math.max(0, timeLeft - dt);

    // Player movement
    if (player.alive) {
      const input = ui.getMoveInput();
      moveHole(player, input.x, input.z, input.mag, dt);
    }

    // Bots AI
    if (currentMode === 'battle') {
      for (let i = 0; i < bots.length; i++) {
        updateBotAI(bots[i], activeHoles, mapData, dt);
      }
    }

    // Physics, swallows, growth, PvP & particles
    stepHolePhysics({
      holes: activeHoles,
      mapData,
      fallingProps,
      dt,
      elapsedTime,
      mode: currentMode,
      callbacks: physicsCallbacks,
    });

    particles.update(dt);
    ui.updateRespawnOverlay(player);

    // Throttled HUD DOM updates (10 Hz)
    hudSyncTimer += dt;
    if (hudSyncTimer >= 0.1) {
      hudSyncTimer = 0;
      ui.updateHUD({ mode: currentMode, timeLeft, player, holes: activeHoles, mapData });
    }

    if (timeLeft <= 0) {
      gameState = 'ended';
      ui.showEndScreen({ mode: currentMode, player, holes: activeHoles, mapData });
    }
  } else {
    particles.update(dt);
  }

  updateCamera(dt);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
