import { ARENA_HALF, KARLSRUHE_HOTSPOTS } from './mapKarlsruhe.js';
import { moveHole } from './holeAndPhysics.js';

export const BOT_CONFIGS = [
  {
    id: 'bot_1',
    name: 'FächerFresser',
    colorHex: '#ef4444',
    profile: { aggression: 0.65, searchRadius: 34, speedFactor: 0.94, caution: 1.05 },
  },
  {
    id: 'bot_2',
    name: 'PyramidenPro',
    colorHex: '#f59e0b',
    profile: { aggression: 0.55, searchRadius: 36, speedFactor: 0.96, caution: 1.0 },
  },
  {
    id: 'bot_3',
    name: 'Schlossgeist',
    colorHex: '#8b5cf6',
    profile: { aggression: 0.45, searchRadius: 38, speedFactor: 0.92, caution: 1.15 },
  },
  {
    id: 'bot_4',
    name: 'KaiserCruiser',
    colorHex: '#10b981',
    profile: { aggression: 0.50, searchRadius: 35, speedFactor: 0.95, caution: 1.05 },
  },
  {
    id: 'bot_5',
    name: 'ZKM_Glitch',
    colorHex: '#ec4899',
    profile: { aggression: 0.72, searchRadius: 33, speedFactor: 0.97, caution: 0.92 },
  },
  {
    id: 'bot_6',
    name: 'TurmbergTitan',
    colorHex: '#f97316',
    profile: { aggression: 0.68, searchRadius: 36, speedFactor: 0.93, caution: 0.95 },
  },
  {
    id: 'bot_7',
    name: 'RathausRäuber',
    colorHex: '#3b82f6',
    profile: { aggression: 0.58, searchRadius: 34, speedFactor: 0.94, caution: 1.08 },
  },
];

const _botQueryBuf = [];
const _clusterBuf = [];

function pickNewSectorTarget(bot, minDist = 36) {
  let bestX = 0;
  let bestZ = 0;
  let bestWeight = -Infinity;

  for (let i = 0; i < KARLSRUHE_HOTSPOTS.length; i++) {
    const hs = KARLSRUHE_HOTSPOTS[i];
    const d = Math.hypot(hs.x - bot.x, hs.z - bot.z);
    if (d < minDist) continue;
    const jitter = Math.random() * 28;
    const weight = jitter - d * 0.12;
    if (weight > bestWeight) {
      bestWeight = weight;
      bestX = hs.x + (Math.random() - 0.5) * 14;
      bestZ = hs.z + (Math.random() - 0.5) * 14;
    }
  }
  if (bestWeight === -Infinity) {
    bestX = (Math.random() - 0.5) * 140;
    bestZ = (Math.random() - 0.5) * 140;
  }
  bot.aiTargetX = Math.max(-ARENA_HALF + 8, Math.min(ARENA_HALF - 8, bestX));
  bot.aiTargetZ = Math.max(-ARENA_HALF + 8, Math.min(ARENA_HALF - 8, bestZ));
}

function chooseClusterHotspot(bot, grid) {
  const edibleMax = bot.radius * 0.90;
  let bestX = bot.aiTargetX;
  let bestZ = bot.aiTargetZ;
  let bestScore = -Infinity;

  for (let i = 0; i < KARLSRUHE_HOTSPOTS.length; i++) {
    const hs = KARLSRUHE_HOTSPOTS[i];
    const d = Math.hypot(hs.x - bot.x, hs.z - bot.z);
    if (d < 12) continue;
    grid.queryRadius(hs.x, hs.z, 20, _clusterBuf);
    let value = 0;
    for (let j = 0; j < _clusterBuf.length; j++) {
      const p = _clusterBuf[j];
      if (p.state !== 'standing') continue;
      if (p.swallowRadius > edibleMax) continue;
      const sizeBonus = 1 + (p.swallowRadius / Math.max(1, edibleMax)) * 1.4;
      value += p.points * sizeBonus;
    }
    const score = value / (d + 25);
    if (score > bestScore) {
      bestScore = score;
      bestX = hs.x;
      bestZ = hs.z;
    }
  }
  return { x: bestX, z: bestZ, score: bestScore };
}

export function updateBotAI(bot, allHoles, mapData, dt) {
  if (!bot.alive || bot.isPlayer) return;
  const { grid } = mapData;
  const profile = bot.profile || { aggression: 0.55, searchRadius: 35, speedFactor: 0.94, caution: 1.0 };

  let steerX = 0;
  let steerZ = 0;

  // 1. Evaluate nearby threats (FLEE) & prey (HUNT)
  let threatX = 0;
  let threatZ = 0;
  let dangerCount = 0;

  let bestPrey = null;
  let bestPreyDist = Infinity;

  const fleeRadius = (18 + bot.radius * 1.9) * profile.caution;
  const huntRadius = (24 + bot.radius * 1.7) * (0.75 + profile.aggression * 0.5);

  for (let i = 0; i < allHoles.length; i++) {
    const other = allHoles[i];
    if (!other.alive || other === bot) continue;
    const dx = other.x - bot.x;
    const dz = other.z - bot.z;
    const dist = Math.hypot(dx, dz);

    // Bigger hole threatens bot
    if (other.radius >= bot.radius * 1.14 && dist < fleeRadius + other.radius) {
      const inv = 1 / Math.max(1.5, dist - other.radius * 0.5);
      threatX -= (dx / Math.max(0.1, dist)) * inv;
      threatZ -= (dz / Math.max(0.1, dist)) * inv;
      dangerCount++;
    } else if (
      other.invulnerableTimer <= 0 &&
      bot.radius >= other.radius * 1.20 &&
      dist < huntRadius + bot.radius
    ) {
      if (dist < bestPreyDist) {
        bestPreyDist = dist;
        bestPrey = other;
      }
    }
  }

  // Soft wall repulsion so bots don't trap themselves in corners while fleeing
  const edgeThreshold = ARENA_HALF - Math.max(10, bot.radius * 1.4);
  if (bot.x > edgeThreshold) threatX -= ((bot.x - edgeThreshold) / 10) * 0.8;
  if (bot.x < -edgeThreshold) threatX += ((-edgeThreshold - bot.x) / 10) * 0.8;
  if (bot.z > edgeThreshold) threatZ -= ((bot.z - edgeThreshold) / 10) * 0.8;
  if (bot.z < -edgeThreshold) threatZ += ((-edgeThreshold - bot.z) / 10) * 0.8;

  // Anti-stuck check (every 1.5s)
  bot.stuckTimer += dt;
  if (bot.stuckTimer >= 1.5) {
    const moved = Math.hypot(bot.x - bot.lastProgressX, bot.z - bot.lastProgressZ);
    const grew = bot.radius - bot.lastProgressR;
    bot.lastProgressX = bot.x;
    bot.lastProgressZ = bot.z;
    bot.lastProgressR = bot.radius;
    bot.stuckTimer = 0;

    if ((moved < 2.5 || grew < 0.015) && dangerCount === 0 && !bestPrey) {
      pickNewSectorTarget(bot, 38);
      bot.forceClusterTimer = 2.6;
      bot.aiState = 'CLUSTER';
    }
  }

  if (bot.forceClusterTimer > 0) {
    bot.forceClusterTimer = Math.max(0, bot.forceClusterTimer - dt);
  }

  // Priority state machine: FLEE > HUNT > forced CLUSTER > FARM / CLUSTER
  if (dangerCount > 0) {
    bot.aiState = 'FLEE';
    steerX = threatX;
    steerZ = threatZ;
  } else if (bestPrey && Math.random() < 0.995) {
    bot.aiState = 'HUNT';
    // Lead target slightly by velocity
    const leadTime = Math.min(0.85, bestPreyDist / 26);
    const tx = Math.max(-ARENA_HALF + 6, Math.min(ARENA_HALF - 6, bestPrey.x + bestPrey.vx * leadTime));
    const tz = Math.max(-ARENA_HALF + 6, Math.min(ARENA_HALF - 6, bestPrey.z + bestPrey.vz * leadTime));
    steerX = tx - bot.x;
    steerZ = tz - bot.z;
  } else if (bot.forceClusterTimer > 0) {
    bot.aiState = 'CLUSTER';
    steerX = bot.aiTargetX - bot.x;
    steerZ = bot.aiTargetZ - bot.z;
    if (Math.hypot(steerX, steerZ) < 6) {
      bot.forceClusterTimer = 0;
    }
  } else {
    bot.aiTimer -= dt;
    if (bot.aiTimer <= 0) {
      bot.aiTimer = 0.22 + Math.random() * 0.14;
      const edibleMax = bot.radius * 0.90;
      const scanRadius = profile.searchRadius + bot.radius * 1.4;
      grid.queryRadius(bot.x, bot.z, scanRadius, _botQueryBuf);

      let bestProp = null;
      let bestUtil = -Infinity;
      let edibleCount = 0;

      for (let i = 0; i < _botQueryBuf.length; i++) {
        const p = _botQueryBuf[i];
        if (p.state !== 'standing') continue;
        // Strictly ignore objects currently too big for this bot
        if (p.swallowRadius > edibleMax) continue;

        edibleCount++;
        const dx = p.x - bot.x;
        const dz = p.z - bot.z;
        const distSq = dx * dx + dz * dz;
        const sizeRatio = p.swallowRadius / Math.max(0.5, edibleMax);
        const sizeBonus = 0.75 + sizeRatio * 1.9 + (p.isLandmark ? 1.15 : 0);
        const util = (p.points * sizeBonus) / (distSq + 18);
        if (util > bestUtil) {
          bestUtil = util;
          bestProp = p;
        }
      }

      if (bestProp && edibleCount >= 2) {
        bot.aiState = 'FARM';
        bot.aiTargetX = bestProp.x;
        bot.aiTargetZ = bestProp.z;
      } else {
        bot.aiState = 'CLUSTER';
        const cluster = chooseClusterHotspot(bot, grid);
        if (cluster.score > 0) {
          bot.aiTargetX = cluster.x;
          bot.aiTargetZ = cluster.z;
        } else {
          pickNewSectorTarget(bot, 35);
        }
      }
    }

    steerX = bot.aiTargetX - bot.x;
    steerZ = bot.aiTargetZ - bot.z;
  }

  const len = Math.hypot(steerX, steerZ);
  if (len > 0.01) {
    moveHole(bot, steerX / len, steerZ / len, 1.0, dt);
  } else {
    moveHole(bot, 0, 0, 0, dt);
  }
}
