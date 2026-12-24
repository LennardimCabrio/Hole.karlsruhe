import { HOLE_COLORS, computeLevelInfo } from './holeAndPhysics.js';

const STORAGE_KEY_BEST = 'hole_karlsruhe_solo_best_v1';

function loadSoloBest() {
  try {
    const val = Number(localStorage.getItem(STORAGE_KEY_BEST) || '0');
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function saveSoloBest(score) {
  try {
    localStorage.setItem(STORAGE_KEY_BEST, String(Math.floor(score)));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function formatTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function createUI(canvas, { onStart, onRestart, onReturnToMenu, onColorPreview }) {
  const elStart = document.getElementById('start-screen');
  const elEnd = document.getElementById('end-screen');
  const elHud = document.getElementById('hud');
  const elBannerLayer = document.getElementById('banner-layer');
  const elRespawn = document.getElementById('respawn-overlay');
  const elRespawnBy = document.getElementById('respawn-by');
  const elRespawnTimer = document.getElementById('respawn-timer');
  const elHint = document.getElementById('controls-hint');

  const elScore = document.getElementById('hud-score');
  const elLevel = document.getElementById('hud-level');
  const elRadius = document.getElementById('hud-radius');
  const elProgress = document.getElementById('hud-progress');
  const elTimer = document.getElementById('hud-timer');
  const elModeBadge = document.getElementById('hud-mode-badge');

  const elBattlePanel = document.getElementById('hud-battle-panel');
  const elLeaderboard = document.getElementById('leaderboard-list');
  const elSoloPanel = document.getElementById('hud-solo-panel');
  const elSoloPercent = document.getElementById('solo-percent');
  const elSoloPercentBar = document.getElementById('solo-percent-bar');
  const elSoloLandmarks = document.getElementById('solo-landmarks');
  const elSoloBest = document.getElementById('solo-best');

  const elEndKicker = document.getElementById('end-kicker');
  const elEndTitle = document.getElementById('end-title');
  const elEndSummary = document.getElementById('end-summary');
  const elEndBattleSection = document.getElementById('end-battle-section');
  const elEndLeaderboard = document.getElementById('end-leaderboard');
  const elEndSoloSection = document.getElementById('end-solo-section');
  const elEndSoloScore = document.getElementById('end-solo-score');
  const elEndSoloPercent = document.getElementById('end-solo-percent');
  const elEndSoloBest = document.getElementById('end-solo-best');
  const elEndNewRecord = document.getElementById('end-new-record');
  const elEndLmCount = document.getElementById('end-landmarks-count');
  const elEndLmGrid = document.getElementById('end-landmarks-grid');

  const elJoystick = document.getElementById('joystick');
  const elJoystickBase = document.getElementById('joystick-base');
  const elJoystickKnob = document.getElementById('joystick-knob');

  const state = {
    mode: 'battle',
    duration: 120,
    colorHex: HOLE_COLORS[0].hex,
    soloBest: loadSoloBest(),
    hasMoved: false,
  };

  // --- Color Swatches ---
  const swatchContainer = document.getElementById('color-swatches');
  HOLE_COLORS.forEach((col, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'color-swatch' + (idx === 0 ? ' active' : '');
    btn.style.background = col.hex;
    btn.setAttribute('aria-label', col.label);
    btn.title = col.label;
    btn.addEventListener('click', () => {
      state.colorHex = col.hex;
      swatchContainer.querySelectorAll('.color-swatch').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      onColorPreview?.(col.hex);
    });
    swatchContainer.appendChild(btn);
  });

  // --- Mode Buttons ---
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.mode;
      document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // --- Duration Buttons ---
  document.querySelectorAll('[data-duration]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.duration = Number(btn.dataset.duration);
      document.querySelectorAll('[data-duration]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // --- Primary Actions ---
  document.getElementById('start-btn').addEventListener('click', () => {
    onStart?.({ mode: state.mode, duration: state.duration, colorHex: state.colorHex });
  });
  document.getElementById('restart-btn').addEventListener('click', () => {
    onRestart?.({ mode: state.mode, duration: state.duration, colorHex: state.colorHex });
  });
  document.getElementById('menu-btn').addEventListener('click', () => {
    onReturnToMenu?.();
  });

  // --- Input Controller (Mouse + WASD/Arrows + Touch Floating Joystick) ---
  const keys = new Set();
  const mouseState = { active: false, x: 0, y: 0 };
  const touchState = { active: false, id: null, startX: 0, startY: 0, curX: 0, curY: 0 };
  let lastInputKind = 'none'; // 'keyboard' | 'mouse' | 'touch'

  const markMoved = () => {
    if (!state.hasMoved) {
      state.hasMoved = true;
      elHint.classList.add('faded');
    }
  };

  const onKeyDown = (e) => {
    const code = e.code;
    if (
      code === 'ArrowUp' || code === 'ArrowDown' ||
      code === 'ArrowLeft' || code === 'ArrowRight' ||
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD'
    ) {
      keys.add(code);
      lastInputKind = 'keyboard';
      markMoved();
    }
  };
  const onKeyUp = (e) => keys.delete(e.code);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => {
    keys.clear();
    mouseState.active = false;
    touchState.active = false;
    elJoystick.classList.add('hidden');
  });

  canvas.addEventListener('mousemove', (e) => {
    mouseState.active = true;
    mouseState.x = e.clientX;
    mouseState.y = e.clientY;
    if (keys.size === 0 && !touchState.active) {
      lastInputKind = 'mouse';
    }
  });
  canvas.addEventListener('mouseleave', () => {
    mouseState.active = false;
  });

  const JOY_RADIUS = 46;
  canvas.addEventListener('touchstart', (e) => {
    if (touchState.active || e.changedTouches.length === 0) return;
    e.preventDefault();
    const t = e.changedTouches[0];
    touchState.active = true;
    touchState.id = t.identifier;
    touchState.startX = t.clientX;
    touchState.startY = t.clientY;
    touchState.curX = t.clientX;
    touchState.curY = t.clientY;
    lastInputKind = 'touch';
    markMoved();

    elJoystickBase.style.left = `${t.clientX}px`;
    elJoystickBase.style.top = `${t.clientY}px`;
    elJoystickKnob.style.transform = 'translate(-50%, -50%)';
    elJoystick.classList.remove('hidden');
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    if (!touchState.active) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === touchState.id) {
        e.preventDefault();
        touchState.curX = t.clientX;
        touchState.curY = t.clientY;
        const dx = t.clientX - touchState.startX;
        const dy = t.clientY - touchState.startY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(JOY_RADIUS, dist);
        const kx = dist > 0.01 ? (dx / dist) * clamped : 0;
        const ky = dist > 0.01 ? (dy / dist) * clamped : 0;
        elJoystickKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
        break;
      }
    }
  }, { passive: false });

  const endTouch = (e) => {
    if (!touchState.active) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === touchState.id) {
        touchState.active = false;
        touchState.id = null;
        elJoystick.classList.add('hidden');
        break;
      }
    }
  };
  canvas.addEventListener('touchend', endTouch, { passive: false });
  canvas.addEventListener('touchcancel', endTouch, { passive: false });

  function getMoveInput() {
    // 1. Touch joystick takes priority
    if (touchState.active) {
      const dx = touchState.curX - touchState.startX;
      const dy = touchState.curY - touchState.startY;
      const dist = Math.hypot(dx, dy);
      if (dist < 6) return { x: 0, z: 0, mag: 0 };
      return {
        x: dx / dist,
        z: dy / dist,
        mag: Math.min(1, dist / JOY_RADIUS),
      };
    }

    // 2. Keyboard WASD / Arrows
    let kx = 0;
    let kz = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) kx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) kx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) kz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) kz += 1;
    if (kx !== 0 || kz !== 0) {
      const len = Math.hypot(kx, kz);
      return { x: kx / len, z: kz / len, mag: 1 };
    }

    // 3. Mouse pointer relative to screen center
    if (mouseState.active && lastInputKind === 'mouse') {
      const cx = window.innerWidth * 0.5;
      const cy = window.innerHeight * 0.52;
      const dx = mouseState.x - cx;
      const dy = mouseState.y - cy;
      const dist = Math.hypot(dx, dy);
      const deadZone = 18;
      if (dist > deadZone) {
        markMoved();
        const maxDist = Math.min(window.innerWidth, window.innerHeight) * 0.24;
        return {
          x: dx / dist,
          z: dy / dist,
          mag: Math.min(1, (dist - deadZone) / Math.max(40, maxDist)),
        };
      }
    }

    return { x: 0, z: 0, mag: 0 };
  }

  // --- Screen Management ---
  function showStartScreen() {
    elStart.classList.remove('hidden');
    elEnd.classList.add('hidden');
    elHud.classList.add('hidden');
    elRespawn.classList.add('hidden');
    elBannerLayer.innerHTML = '';
    elJoystick.classList.add('hidden');
    touchState.active = false;
  }

  function showPlayingHUD(mode) {
    elStart.classList.add('hidden');
    elEnd.classList.add('hidden');
    elHud.classList.remove('hidden');
    elRespawn.classList.add('hidden');
    elBannerLayer.innerHTML = '';
    elModeBadge.textContent = mode === 'battle' ? 'BATTLE' : 'SOLO';
    elBattlePanel.classList.toggle('hidden', mode !== 'battle');
    elSoloPanel.classList.toggle('hidden', mode !== 'solo');
    elSoloBest.textContent = state.soloBest.toLocaleString('de-DE');
    state.hasMoved = false;
    elHint.classList.remove('faded');
  }

  function showBanner(text, kind = 'landmark') {
    const el = document.createElement('div');
    el.className = `banner-toast ${kind}`;
    el.textContent = text;
    elBannerLayer.appendChild(el);
    // Keep stack tidy
    while (elBannerLayer.children.length > 3) {
      elBannerLayer.removeChild(elBannerLayer.firstChild);
    }
    window.setTimeout(() => {
      el.remove();
    }, 2450);
  }

  function updateRespawnOverlay(player) {
    if (!player || player.alive) {
      elRespawn.classList.add('hidden');
      return;
    }
    elRespawn.classList.remove('hidden');
    elRespawnBy.textContent = player.eatenByName
      ? `Verschluckt von ${player.eatenByName}`
      : 'Gleich geht es weiter';
    elRespawnTimer.textContent = String(Math.max(1, Math.ceil(player.respawnTimer)));
  }

  function updateHUD({ mode, timeLeft, player, holes, mapData }) {
    elTimer.textContent = formatTime(timeLeft);
    elTimer.classList.toggle('urgent', timeLeft <= 15);

    elScore.textContent = Math.floor(player.score).toLocaleString('de-DE');
    const { level, progress } = computeLevelInfo(player.radius);
    elLevel.textContent = `Stufe ${level}`;
    elRadius.textContent = `Ø ${(player.radius * 2).toFixed(1).replace('.', ',')} m`;
    elProgress.style.width = `${Math.round(progress * 100)}%`;

    if (mode === 'battle') {
      const sorted = [...holes].sort((a, b) => b.score - a.score);
      let html = '';
      for (let i = 0; i < sorted.length; i++) {
        const h = sorted[i];
        const cls = h.isPlayer ? 'is-player' : '';
        html += `<li class="${cls}">
          <span class="lb-rank">${i + 1}.</span>
          <span class="lb-dot" style="background:${h.colorHex}"></span>
          <span class="lb-name">${h.name}</span>
          <span class="lb-score">${Math.floor(h.score)}</span>
        </li>`;
      }
      elLeaderboard.innerHTML = html;
    } else {
      const total = Math.max(1, mapData.totalProps);
      const pct = Math.min(100, (player.swallowedCount / total) * 100);
      elSoloPercent.textContent = `${pct.toFixed(1).replace('.', ',')}%`;
      elSoloPercentBar.style.width = `${pct.toFixed(1)}%`;
      elSoloLandmarks.textContent = `${player.landmarksEaten.length}/${mapData.landmarks.length}`;
      const displayBest = Math.max(state.soloBest, Math.floor(player.score));
      elSoloBest.textContent = displayBest.toLocaleString('de-DE');
    }
  }

  function showEndScreen({ mode, player, holes, mapData }) {
    elHud.classList.add('hidden');
    elRespawn.classList.add('hidden');
    elJoystick.classList.add('hidden');
    elEnd.classList.remove('hidden');

    const totalLm = mapData.landmarks.length;
    const eatenSet = new Set(player.landmarksEaten);
    elEndLmCount.textContent = `${eatenSet.size}/${totalLm}`;
    elEndLmGrid.innerHTML = mapData.landmarks
      .map((lm) => {
        const eaten = eatenSet.has(lm.name);
        return `<span class="lm-badge ${eaten ? 'eaten' : ''}">${eaten ? '✓ ' : ''}${lm.name}</span>`;
      })
      .join('');

    if (mode === 'battle') {
      const sorted = [...holes].sort((a, b) => b.score - a.score);
      const rank = sorted.findIndex((h) => h.isPlayer) + 1;
      elEndKicker.textContent = 'BATTLE BEENDET';
      elEndTitle.textContent = rank === 1 ? 'Sieg! Platz 1 🏆' : `Platz ${rank} von ${sorted.length}`;
      elEndSummary.textContent = `${Math.floor(player.score).toLocaleString('de-DE')} Punkte · Ø ${(player.radius * 2).toFixed(1).replace('.', ',')} m`;
      elEndBattleSection.classList.remove('hidden');
      elEndSoloSection.classList.add('hidden');
      elEndLeaderboard.innerHTML = sorted
        .map(
          (h, idx) => `<li class="${h.isPlayer ? 'is-player' : ''}">
            <span class="lb-rank">${idx + 1}.</span>
            <span class="lb-dot" style="background:${h.colorHex}"></span>
            <span class="lb-name">${h.name}</span>
            <span class="lb-score">${Math.floor(h.score).toLocaleString('de-DE')} PKT</span>
          </li>`
        )
        .join('');
    } else {
      const score = Math.floor(player.score);
      const pct = Math.min(100, (player.swallowedCount / Math.max(1, mapData.totalProps)) * 100);
      const isNewRecord = score > state.soloBest;
      if (isNewRecord) {
        state.soloBest = score;
        saveSoloBest(score);
      }
      elEndKicker.textContent = 'SOLO-LAUF BEENDET';
      elEndTitle.textContent = eatenSet.size === totalLm ? 'Karlsruhe verschluckt!' : 'Starke Runde!';
      elEndSummary.textContent = `${player.swallowedCount} von ${mapData.totalProps} Objekten verschluckt`;
      elEndBattleSection.classList.add('hidden');
      elEndSoloSection.classList.remove('hidden');
      elEndSoloScore.textContent = score.toLocaleString('de-DE');
      elEndSoloPercent.textContent = `${pct.toFixed(1).replace('.', ',')}%`;
      elEndSoloBest.textContent = state.soloBest.toLocaleString('de-DE');
      elEndNewRecord.classList.toggle('hidden', !isNewRecord);
    }
  }

  return {
    getSettings: () => ({ mode: state.mode, duration: state.duration, colorHex: state.colorHex }),
    getMoveInput,
    showStartScreen,
    showPlayingHUD,
    showBanner,
    updateRespawnOverlay,
    updateHUD,
    showEndScreen,
  };
}
