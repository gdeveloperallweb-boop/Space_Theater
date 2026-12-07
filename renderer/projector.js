const projectionWrap = document.getElementById('projection-wrap');
const stageEl = document.getElementById('stage');
const cornerMaskSvg = document.getElementById('corner-mask-svg');
const videoIdle = document.getElementById('video-idle');
const videoMain = document.getElementById('video-main');
const fallbackBanner = document.getElementById('no-video-fallback');
const warpCanvas = document.getElementById('warp-canvas');
const malfunctionOverlay = document.getElementById('malfunction-overlay');
const ctx = warpCanvas.getContext('2d');

const bottomDock = document.getElementById('bottom-dock');
const hudContainer = document.getElementById('console-hud');
const hudLabel = document.getElementById('hud-label');
const hudBarFill = document.getElementById('hud-bar-fill');
const hudSub = document.getElementById('hud-sub');
const hudPct = document.getElementById('hud-pct');

const teleSidePanels = document.querySelectorAll('.tele-side');
const shipWireframe = document.getElementById('ship-wireframe');
const teleAlt = document.getElementById('tele-alt');
const teleO2 = document.getElementById('tele-o2');
const teleTemp = document.getElementById('tele-temp');
const teleEngine = document.getElementById('tele-engine');
const teleEngineText = document.getElementById('tele-engine-text');
const engineWireframe = document.getElementById('engine-wireframe');
const teleCorePct = document.getElementById('tele-core-pct');
const teleCoreFill = document.getElementById('tele-core-fill');
const teleMission = document.getElementById('tele-mission');

let currentConfig = {};
let currentState = 'IDLE';
let prevState = 'IDLE';
let lastSnapshot = null;
let loadedIdlePath = '';
let loadedMainPath = '';
let isRechargingCore = false;
let rechargePct = 100;
let rechargeInterval = null;
let engagedPanelHoldUntil = 0;
let engagedPanelTimer = null;
let engagedSubText = 'HYPERDRIVE ACTIVE';

// ---------------------------------------------------------------------------
// Path Helper
// ---------------------------------------------------------------------------
function toFileUrl(winPath) {
  if (!winPath) return '';
  const normalized = winPath.replace(/\\/g, '/');
  return encodeURI(`file:///${normalized}`).replace(/#/g, '%23');
}

// ---------------------------------------------------------------------------
// Web Audio API Hyperspace Sound Synthesizer
// ---------------------------------------------------------------------------
let audioCtx = null;

function ensureAudioContext() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) audioCtx = new AudioCtx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

let activeSfxAudio = null;
let sfxFadeInterval = null;
let mainAudioFadeInterval = null;
let isMainAudioFading = false;

function fadeOutAudioElement(audioEl, durationMs, onComplete) {
  if (!audioEl) {
    if (onComplete) onComplete();
    return null;
  }
  const startVol = audioEl.volume;
  if (startVol <= 0.01 || audioEl.paused) {
    audioEl.volume = 0;
    if (onComplete) onComplete();
    return null;
  }
  const stepMs = 30;
  const steps = Math.max(1, Math.floor(durationMs / stepMs));
  const stepDelta = startVol / steps;
  const timer = setInterval(() => {
    const next = Math.max(0, audioEl.volume - stepDelta);
    audioEl.volume = next;
    if (next <= 0.005) {
      clearInterval(timer);
      audioEl.volume = 0;
      if (onComplete) onComplete();
    }
  }, stepMs);
  return timer;
}

function fadeOutCustomSfx(durationMs = 600) {
  if (sfxFadeInterval) {
    clearInterval(sfxFadeInterval);
    sfxFadeInterval = null;
  }
  if (!activeSfxAudio) return;
  const target = activeSfxAudio;
  sfxFadeInterval = fadeOutAudioElement(target, durationMs, () => {
    sfxFadeInterval = null;
    target.pause();
    if (activeSfxAudio === target) activeSfxAudio = null;
  });
}

function fadeOutMainVideoAudio(durationMs = 550) {
  if (mainAudioFadeInterval) {
    clearInterval(mainAudioFadeInterval);
    mainAudioFadeInterval = null;
  }
  isMainAudioFading = true;
  mainAudioFadeInterval = fadeOutAudioElement(videoMain, durationMs, () => {
    mainAudioFadeInterval = null;
    videoMain.pause();
  });
}

function cancelMainAudioFade() {
  if (mainAudioFadeInterval) {
    clearInterval(mainAudioFadeInterval);
    mainAudioFadeInterval = null;
  }
  isMainAudioFading = false;
  const vol = currentConfig.muted ? 0 : Math.max(0, Math.min(1, currentConfig.volume ?? 0.85));
  videoMain.volume = vol;
}

function playCustomSfx(absPath) {
  if (!absPath || currentConfig.muted) return false;
  const masterVol = Math.max(0, Math.min(1, currentConfig.volume ?? 0.85));
  if (masterVol <= 0.01) return true;

  try {
    if (sfxFadeInterval) {
      clearInterval(sfxFadeInterval);
      sfxFadeInterval = null;
    }
    if (activeSfxAudio) {
      activeSfxAudio.pause();
      activeSfxAudio = null;
    }
    const audio = new Audio(toFileUrl(absPath));
    audio.volume = masterVol;
    activeSfxAudio = audio;
    audio.play().catch((err) => console.warn('Custom SFX play error:', err));
    return true;
  } catch (err) {
    console.warn('Custom SFX load error:', err);
    return false;
  }
}

function playWarpSound(direction = 'in', durationMs = 4000) {
  const sfxPath = direction === 'in'
    ? currentMedia?.sfx?.warpInAbsPath
    : (currentMedia?.sfx?.warpOutAbsPath || currentMedia?.sfx?.warpInAbsPath);
  if (sfxPath && playCustomSfx(sfxPath)) {
    return;
  }

  try {
    ensureAudioContext();
    if (!audioCtx || currentConfig.muted) return;

    const masterVol = Math.max(0, Math.min(1, currentConfig.volume ?? 0.85));
    if (masterVol <= 0.01) return;

    const now = audioCtx.currentTime;
    const dur = Math.max(1.5, durationMs / 1000);

    const masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.connect(audioCtx.destination);

    // 1. Sci-fi engine turbine oscillator
    const osc = audioCtx.createOscillator();
    osc.type = 'sawtooth';
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;

    // 2. Sub-bass rumble
    const subOsc = audioCtx.createOscillator();
    subOsc.type = 'sine';
    const subGain = audioCtx.createGain();

    // 3. White-noise hyperspace rush
    const bufferSize = Math.floor(audioCtx.sampleRate * dur);
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = noiseBuffer;

    const noiseFilter = audioCtx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    const noiseGain = audioCtx.createGain();

    // Spin up -> Jump (used for both warp-in and warp-out)
    masterGain.gain.exponentialRampToValueAtTime(masterVol * 0.45, now + dur * 0.65);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.frequency.setValueAtTime(55, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + dur * 0.82);
    filter.frequency.setValueAtTime(140, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + dur * 0.85);

    subOsc.frequency.setValueAtTime(45, now);
    subOsc.frequency.exponentialRampToValueAtTime(95, now + dur * 0.75);
    subGain.gain.setValueAtTime(0.25, now);
    subGain.gain.exponentialRampToValueAtTime(0.7, now + dur * 0.78);
    subGain.gain.exponentialRampToValueAtTime(0.01, now + dur);

    noiseFilter.frequency.setValueAtTime(200, now);
    noiseFilter.frequency.exponentialRampToValueAtTime(4500, now + dur * 0.82);
    noiseGain.gain.setValueAtTime(0.05, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.55, now + dur * 0.8);
    noiseGain.gain.exponentialRampToValueAtTime(0.01, now + dur);

    osc.connect(filter);
    filter.connect(masterGain);

    subOsc.connect(subGain);
    subGain.connect(masterGain);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);

    osc.start(now);
    subOsc.start(now);
    noise.start(now);

    osc.stop(now + dur);
    subOsc.stop(now + dur);
    noise.stop(now + dur);
  } catch (err) {
    console.warn('Warp audio synth error:', err);
  }
}

// ---------------------------------------------------------------------------
// Star Wars Hyperspace Warp Engine (HTML5 Canvas)
// ---------------------------------------------------------------------------
const STAR_COUNT = 750;
let stars = [];
let warpAnimId = null;
let warpMode = null; // 'in' | 'out' | null
let warpStartTime = 0;
let warpDuration = 4000;

function resizeCanvas() {
  warpCanvas.width = window.innerWidth;
  warpCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

function initStars() {
  stars = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    stars.push(createStar(true));
  }
}

function createStar(randomZ = false) {
  const w = warpCanvas.width || 1920;
  const h = warpCanvas.height || 1080;
  const z = randomZ ? Math.random() * 1400 + 50 : 1450;
  // Spread across wide field
  const x = (Math.random() - 0.5) * w * 2.2;
  const y = (Math.random() - 0.5) * h * 2.2;
  const hue = Math.random() < 0.72 ? 200 + Math.random() * 25 : 40 + Math.random() * 20;
  return { x, y, z, pz: z, hue };
}

function easeInExpo(t) {
  return t === 0 ? 0 : Math.pow(2, 10 * t - 10);
}

function easeOutExpo(t) {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

let warpFadeTimer = null;

function startWarpAnimation(mode, durationMs) {
  if (warpFadeTimer) {
    clearTimeout(warpFadeTimer);
    warpFadeTimer = null;
  }
  warpMode = mode;
  warpDuration = Math.max(1200, durationMs || 4000);
  warpStartTime = performance.now();
  initStars();
  warpCanvas.classList.add('visible');

  if (warpAnimId) cancelAnimationFrame(warpAnimId);
  playWarpSound(mode, warpDuration);
  warpAnimId = requestAnimationFrame(renderWarpFrame);
}

function fadeOutWarpAnimation() {
  // Let CSS opacity fade out smoothly (1.2s) while stars keep moving, then clear canvas
  warpCanvas.classList.remove('visible');
  if (warpFadeTimer) clearTimeout(warpFadeTimer);
  warpFadeTimer = setTimeout(() => {
    warpFadeTimer = null;
    stopWarpAnimation();
  }, 1250);
}

function stopWarpAnimation() {
  if (warpFadeTimer) {
    clearTimeout(warpFadeTimer);
    warpFadeTimer = null;
  }
  warpMode = null;
  warpCanvas.classList.remove('visible');
  if (warpAnimId) {
    cancelAnimationFrame(warpAnimId);
    warpAnimId = null;
  }
  ctx.clearRect(0, 0, warpCanvas.width, warpCanvas.height);
}

function renderWarpFrame(now) {
  if (!warpMode) return;

  const elapsed = now - warpStartTime;
  const t = Math.min(1, elapsed / warpDuration);
  const w = warpCanvas.width;
  const h = warpCanvas.height;
  const cx = w / 2;
  const cy = h / 2;

  // Smoothly ramp from space backdrop into full hyperspace streaks, then bright flash at end
  const accel = easeInExpo(Math.min(1, t * 1.12));
  const speed = 4 + accel * 92;
  const trailFactor = Math.min(1, t * 1.4);
  const bgAlpha = Math.min(0.96, 0.25 + t * 0.75);
  const flashAlpha = t > 0.82 ? ((t - 0.82) / 0.18) * 0.75 : 0;

  // Clear or trail background
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = `rgba(2, 6, 18, ${bgAlpha})`;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < stars.length; i++) {
    const s = stars[i];
    s.pz = s.z + speed * (1.2 + trailFactor * 2.4);
    s.z -= speed;

    if (s.z <= 8) {
      stars[i] = createStar(false);
      continue;
    }

    const sx = (s.x / s.z) * 420 + cx;
    const sy = (s.y / s.z) * 420 + cy;
    const px = (s.x / s.pz) * 420 + cx;
    const py = (s.y / s.pz) * 420 + cy;

    if (sx < -100 || sx > w + 100 || sy < -100 || sy > h + 100) {
      stars[i] = createStar(false);
      continue;
    }

    const depthRatio = 1 - s.z / 1450;
    const lineWidth = Math.max(0.8, depthRatio * (2.2 + trailFactor * 2.2));
    const alpha = Math.min(1, 0.25 + depthRatio * 0.9);

    ctx.strokeStyle = `hsla(${s.hue}, 90%, ${72 + depthRatio * 28}%, ${Math.max(0, alpha)})`;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(sx, sy);
    ctx.stroke();
  }

  // Central hyperspace glow & transition flash
  if (flashAlpha > 0.01) {
    ctx.globalCompositeOperation = 'source-over';
    const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.75);
    grad.addColorStop(0, `rgba(220, 245, 255, ${flashAlpha})`);
    grad.addColorStop(0.5, `rgba(90, 195, 255, ${flashAlpha * 0.65})`);
    grad.addColorStop(1, `rgba(10, 30, 70, ${flashAlpha * 0.35})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  if (t < 1 || warpFadeTimer !== null || warpMode === 'in' || warpMode === 'out') {
    // Keep rendering stars while warping or fading out until stopWarpAnimation clears it
    warpAnimId = requestAnimationFrame(renderWarpFrame);
  }
}

// ---------------------------------------------------------------------------
// Video & HUD Synchronization
// ---------------------------------------------------------------------------
let currentMedia = { idleFiles: [], mainFiles: [], activeIdleAbsPath: '', activeMainAbsPath: '' };
let idlePlaylistIndex = 0;

function syncVideosFromSnapshot(snapshot) {
  const cfg = snapshot.config || {};
  const media = snapshot.media || {};
  currentMedia = media;

  const vol = cfg.muted ? 0 : Math.max(0, Math.min(1, cfg.volume ?? 0.85));
  videoIdle.volume = vol * 0.55; // Ambient idle slightly softer
  if (!isMainAudioFading) {
    videoMain.volume = vol;
  }

  const loopAll = Boolean(cfg.idleLoopAll) && (media.idleFiles?.length || 0) > 1;
  videoIdle.loop = !loopAll;

  let targetIdlePath = media.activeIdleAbsPath || '';
  if (loopAll && media.idleFiles.length > 0) {
    if (idlePlaylistIndex >= media.idleFiles.length) idlePlaylistIndex = 0;
    targetIdlePath = media.idleFiles[idlePlaylistIndex].absPath;
  }

  if (targetIdlePath !== loadedIdlePath) {
    loadedIdlePath = targetIdlePath;
    if (loadedIdlePath) {
      videoIdle.src = toFileUrl(loadedIdlePath);
      videoIdle.load();
      if (currentState === 'IDLE') {
        videoIdle.play().catch(() => {});
      }
      fallbackBanner.classList.add('hidden');
    } else {
      videoIdle.removeAttribute('src');
      videoIdle.load();
      fallbackBanner.classList.remove('hidden');
    }
  }

  const targetMainPath = media.activeMainAbsPath || '';
  if (targetMainPath !== loadedMainPath) {
    loadedMainPath = targetMainPath;
    if (loadedMainPath) {
      videoMain.src = toFileUrl(loadedMainPath);
      videoMain.load();
    } else {
      videoMain.removeAttribute('src');
      videoMain.load();
    }
  }
}

videoIdle.addEventListener('ended', () => {
  if (currentConfig.idleLoopAll && currentMedia.idleFiles?.length > 1 && currentState === 'IDLE') {
    idlePlaylistIndex = (idlePlaylistIndex + 1) % currentMedia.idleFiles.length;
    const nextPath = currentMedia.idleFiles[idlePlaylistIndex].absPath;
    loadedIdlePath = nextPath;
    videoIdle.src = toFileUrl(nextPath);
    videoIdle.load();
    videoIdle.play().catch(() => {});
  }
});

let malfunctionActive = false;
let malfunctionTimer = null;

function playMalfunctionSound() {
  const sfxPath = currentMedia?.sfx?.malfunctionAbsPath;
  if (sfxPath && playCustomSfx(sfxPath)) {
    return;
  }

  try {
    ensureAudioContext();
    if (!audioCtx || currentConfig.muted) return;
    const masterVol = Math.max(0, Math.min(1, currentConfig.volume ?? 0.85));
    if (masterVol <= 0.01) return;

    const now = audioCtx.currentTime;
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(masterVol * 0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    gain.connect(audioCtx.destination);

    // Sawtooth power-down drop
    const osc = audioCtx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.55);

    // Warning pulse beep
    const beep = audioCtx.createOscillator();
    beep.type = 'square';
    beep.frequency.setValueAtTime(520, now);
    beep.frequency.setValueAtTime(340, now + 0.16);
    const beepGain = audioCtx.createGain();
    beepGain.gain.setValueAtTime(0.25, now);
    beepGain.gain.setValueAtTime(0.01, now + 0.12);
    beepGain.gain.setValueAtTime(0.25, now + 0.16);
    beepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    osc.connect(gain);
    beep.connect(beepGain);
    beepGain.connect(gain);

    osc.start(now);
    beep.start(now);
    osc.stop(now + 0.65);
    beep.stop(now + 0.36);
  } catch (_) {}
}

function triggerMalfunctionEffect() {
  malfunctionActive = true;
  if (malfunctionTimer) clearTimeout(malfunctionTimer);

  // Restart CSS animations cleanly
  stageEl.classList.remove('shake');
  malfunctionOverlay.classList.remove('flash');
  void stageEl.offsetWidth;
  stageEl.classList.add('shake');
  malfunctionOverlay.classList.add('flash');

  playMalfunctionSound();

  hudContainer.classList.remove('hidden', 'charging', 'engaged');
  hudContainer.classList.add('malfunction');
  hudSub.textContent = 'SYSTEM MALFUNCTION — CHARGE ABORTED';
  hudPct.textContent = 'ERR';
  hudBarFill.style.width = '100%';

  if (currentState === 'IDLE' && currentConfig.fxIdleTelemetryEnabled !== false) {
    teleEngine.className = 'tele-engine fault';
    engineWireframe.className = 'engine-wireframe fault';
    shipWireframe.className = 'ship-wireframe fault';
    teleEngineText.textContent = 'FAULT';
    teleCoreFill.classList.remove('charging', 'recharging');
    teleCoreFill.classList.add('fault');
    teleCorePct.textContent = 'ERR';
  }

  malfunctionTimer = setTimeout(() => {
    malfunctionTimer = null;
    malfunctionActive = false;
    stageEl.classList.remove('shake');
    malfunctionOverlay.classList.remove('flash');
    hudContainer.classList.remove('malfunction');
    teleCoreFill.classList.remove('fault');
    if (currentState === 'PLAYING' || currentState === 'PAUSED') {
      hudContainer.classList.add('hidden');
    } else {
      hudBarFill.style.width = '0%';
      hudSub.textContent = 'THRUSTERS STANDBY';
      hudPct.textContent = '0%';
      const hasMain = Boolean(currentMedia?.activeMainAbsPath);
      const engineCls = isRechargingCore ? 'recharging' : (hasMain ? 'ready' : 'standby');
      teleEngine.className = `tele-engine ${engineCls}`;
      engineWireframe.className = `engine-wireframe ${engineCls}`;
      shipWireframe.className = `ship-wireframe ${isRechargingCore ? 'recharging' : 'nominal'}`;
      teleEngineText.textContent = isRechargingCore ? 'RECHARGING' : (hasMain ? 'READY' : 'STANDBY');
      teleCorePct.textContent = isRechargingCore ? `${Math.round(rechargePct)}%` : '100%';
    }
  }, 950);
}

function triggerEngagedPanelHold(subText = 'HYPERDRIVE ACTIVE', delayMs = 3000) {
  engagedSubText = subText;
  engagedPanelHoldUntil = Date.now() + delayMs;
  if (engagedPanelTimer) clearTimeout(engagedPanelTimer);
  engagedPanelTimer = setTimeout(() => {
    engagedPanelTimer = null;
    if (lastSnapshot) {
      updateHud(lastSnapshot);
      updateIdleTelemetry(lastSnapshot);
    }
  }, delayMs + 20);
}

function clearEngagedPanelHold() {
  engagedPanelHoldUntil = 0;
  if (engagedPanelTimer) {
    clearTimeout(engagedPanelTimer);
    engagedPanelTimer = null;
  }
}

function applyHudLayout(cfg) {
  if (!bottomDock || !cfg) return;
  const bottomOffset = Number(cfg.hudBottomOffset ?? 48);
  const offsetX = Number(cfg.hudOffsetX ?? 0);
  const panelGap = Math.max(0, Number(cfg.hudPanelGap ?? 18));
  const scalePct = Math.max(50, Math.min(150, Number(cfg.hudScale ?? 100)));

  bottomDock.style.bottom = `${bottomOffset}px`;
  bottomDock.style.gap = `${panelGap}px`;
  bottomDock.style.transformOrigin = 'bottom center';
  bottomDock.style.transform = `translateX(calc(-50% + ${offsetX}px)) scale(${scalePct / 100})`;
}

function updateHud(snapshot) {
  const { state, fsrCharge, config } = snapshot;
  const enabled = config.hudEnabled !== false;
  applyHudLayout(config);

  if (malfunctionActive) return;

  if (!enabled) {
    hudContainer.classList.add('hidden');
    hudContainer.classList.remove('charging', 'engaged');
    return;
  }

  if (Date.now() < engagedPanelHoldUntil) {
    hudContainer.classList.remove('hidden', 'charging');
    hudContainer.classList.add('engaged');
    hudBarFill.style.width = '100%';
    hudSub.textContent = engagedSubText;
    hudPct.textContent = '100%';
    return;
  }

  if (state === 'WARPING_IN' || state === 'WARPING_OUT') {
    hudContainer.classList.add('hidden');
    hudContainer.classList.remove('charging', 'engaged');
    return;
  }

  const pct = Math.round((fsrCharge || 0) * 100);

  // During MAIN_MISSION: hide HUD unless visitor is actively pressing FSR to return
  if (state === 'PLAYING' || state === 'PAUSED') {
    if (pct > 3) {
      hudContainer.classList.remove('hidden', 'engaged');
      hudContainer.classList.add('charging');
      hudBarFill.style.width = `${pct}%`;
      hudPct.textContent = `${pct}%`;
      hudSub.textContent = 'CHARGING RETURN WARP';
    } else {
      hudContainer.classList.add('hidden');
      hudContainer.classList.remove('charging', 'engaged');
    }
    return;
  }

  // IDLE state
  hudContainer.classList.remove('hidden', 'engaged');
  hudBarFill.style.width = `${pct}%`;
  hudPct.textContent = `${pct}%`;

  if (pct > 3) {
    hudContainer.classList.add('charging');
    hudSub.textContent = 'CHARGING HYPERDRIVE';
  } else {
    hudContainer.classList.remove('charging');
    hudSub.textContent = 'THRUSTERS STANDBY';
  }
}

function startWarpCoreRecharge() {
  if (rechargeInterval) clearInterval(rechargeInterval);
  isRechargingCore = true;
  rechargePct = 0;

  const durationMs = 4500;
  const stepMs = 80;
  const increment = (100 / durationMs) * stepMs;

  rechargeInterval = setInterval(() => {
    rechargePct = Math.min(100, rechargePct + increment);
    if (currentState === 'IDLE' && !malfunctionActive && (currentConfig.fxIdleTelemetryEnabled !== false)) {
      applyTelemetryVisuals(currentMedia, currentConfig, 0);
    }
    if (rechargePct >= 100) {
      clearInterval(rechargeInterval);
      rechargeInterval = null;
      isRechargingCore = false;
      if (currentState === 'IDLE' && !malfunctionActive) {
        applyTelemetryVisuals(currentMedia, currentConfig, 0);
      }
    }
  }, stepMs);
}

function applyTelemetryVisuals(media, config, fsrCharge) {
  const hasMain = Boolean(media?.activeMainAbsPath);
  const activeMainFile = (media?.mainFiles || []).find((f) => f.relPath === config.activeMainRelPath);
  const missionLabel = activeMainFile
    ? activeMainFile.name.replace(/\.[^/.]+$/, '').toUpperCase()
    : 'NO MISSION';
  teleMission.textContent = missionLabel;

  const pct = Math.round((fsrCharge || 0) * 100);
  if (pct > 3) {
    teleEngine.className = 'tele-engine charging';
    engineWireframe.className = 'engine-wireframe charging';
    shipWireframe.className = 'ship-wireframe charging';
    teleEngineText.textContent = 'CHARGING';
    teleCoreFill.classList.remove('recharging', 'fault');
    teleCoreFill.classList.add('charging');
    teleCoreFill.style.width = '100%';
    teleCorePct.textContent = `${pct}%`;
  } else if (isRechargingCore) {
    const rPct = Math.round(rechargePct);
    teleEngine.className = 'tele-engine recharging';
    engineWireframe.className = 'engine-wireframe recharging';
    shipWireframe.className = 'ship-wireframe recharging';
    teleEngineText.textContent = 'RECHARGING';
    teleCoreFill.classList.remove('charging', 'fault');
    teleCoreFill.classList.add('recharging');
    teleCoreFill.style.width = `${rPct}%`;
    teleCorePct.textContent = `${rPct}%`;
  } else if (hasMain) {
    teleEngine.className = 'tele-engine ready';
    engineWireframe.className = 'engine-wireframe ready';
    shipWireframe.className = 'ship-wireframe nominal';
    teleEngineText.textContent = 'READY';
    teleCoreFill.classList.remove('charging', 'recharging', 'fault');
    teleCoreFill.style.width = '100%';
    teleCorePct.textContent = '100%';
  } else {
    teleEngine.className = 'tele-engine standby';
    engineWireframe.className = 'engine-wireframe standby';
    shipWireframe.className = 'ship-wireframe nominal';
    teleEngineText.textContent = 'STANDBY';
    teleCoreFill.classList.remove('charging', 'recharging', 'fault');
    teleCoreFill.style.width = '30%';
    teleCorePct.textContent = '30%';
  }
}

function setSidePanelsVisible(visible) {
  for (const panel of teleSidePanels) {
    panel.classList.toggle('hidden', !visible);
  }
}

function updateIdleTelemetry(snapshot) {
  const { state, fsrCharge, media, config } = snapshot;
  const enabled = config.fxIdleTelemetryEnabled !== false;

  if (!enabled) {
    setSidePanelsVisible(false);
    return;
  }

  if (malfunctionActive) return;

  if (Date.now() < engagedPanelHoldUntil) {
    setSidePanelsVisible(true);
    teleEngine.className = 'tele-engine ready';
    engineWireframe.className = 'engine-wireframe ready';
    shipWireframe.className = 'ship-wireframe engaged';
    teleEngineText.textContent = 'ENGAGED';
    teleCoreFill.classList.remove('charging', 'recharging', 'fault');
    teleCoreFill.style.width = '100%';
    teleCorePct.textContent = '100%';
    return;
  }

  const pct = Math.round((fsrCharge || 0) * 100);
  if (state === 'PLAYING' || state === 'PAUSED') {
    if (pct > 3) {
      setSidePanelsVisible(true);
      applyTelemetryVisuals(media, config, fsrCharge);
    } else {
      setSidePanelsVisible(false);
    }
    return;
  }

  if (state !== 'IDLE') {
    setSidePanelsVisible(false);
    return;
  }

  setSidePanelsVisible(true);
  applyTelemetryVisuals(media, config, fsrCharge);
}

// Subtle live telemetry drift while in IDLE
setInterval(() => {
  if (currentState !== 'IDLE' || currentConfig.fxIdleTelemetryEnabled === false) return;
  const alt = (408.1 + Math.random() * 0.3).toFixed(1);
  const o2 = (98.4 + Math.random() * 0.4).toFixed(1);
  const temp = (-124.8 + Math.random() * 0.6).toFixed(1);
  teleAlt.textContent = `${alt} KM`;
  teleO2.textContent = `${o2} %`;
  teleTemp.textContent = `${temp} °C`;
}, 2200);

// ---------------------------------------------------------------------------
// Video Events
// ---------------------------------------------------------------------------
videoMain.addEventListener('timeupdate', () => {
  if (currentState === 'PLAYING') {
    window.spaceAPI.sendProjectorEvent('PROGRESS', {
      currentTime: videoMain.currentTime,
      duration: videoMain.duration || 0,
    });
  }
});

videoMain.addEventListener('ended', () => {
  if (currentState === 'PLAYING') {
    window.spaceAPI.sendProjectorEvent('MAIN_ENDED');
  }
});

// ---------------------------------------------------------------------------
// IPC Listeners
// ---------------------------------------------------------------------------
window.spaceAPI.onStateUpdate((snapshot) => {
  lastSnapshot = snapshot;
  const wasMissionActive = prevState !== 'IDLE';
  currentState = snapshot.state;
  currentConfig = snapshot.config || {};
  syncVideosFromSnapshot(snapshot);
  applyProjectionMapping(currentConfig.projectionMapping);
  applyCornerMask(currentConfig.cornerMask);

  if (currentState === 'WARPING_IN' && prevState !== 'WARPING_IN') {
    triggerEngagedPanelHold('HYPERDRIVE ACTIVE', 3000);
  } else if (currentState === 'PLAYING' && prevState === 'IDLE') {
    triggerEngagedPanelHold('HYPERDRIVE ACTIVE', 3000);
  } else if (currentState === 'WARPING_OUT' && prevState !== 'WARPING_OUT') {
    triggerEngagedPanelHold('RETURNING TO EARTH', 3000);
  } else if (wasMissionActive && currentState === 'IDLE') {
    clearEngagedPanelHold();
    startWarpCoreRecharge();
  }

  prevState = currentState;
  updateHud(snapshot);
  updateIdleTelemetry(snapshot);
});

window.spaceAPI.onProjectorCommand((cmd) => {
  switch (cmd.action) {
    case 'START_WARP_IN':
      startWarpAnimation('in', cmd.durationMs);
      setTimeout(() => {
        if (currentState === 'WARPING_IN') videoIdle.pause();
      }, Math.floor((cmd.durationMs || 4200) * 0.4));
      break;

    case 'PLAY_MAIN':
      cancelMainAudioFade();
      fadeOutCustomSfx(700);
      videoMain.currentTime = 0;
      videoMain.classList.add('active');
      videoIdle.classList.remove('active');
      videoIdle.pause();
      videoMain.play().catch((err) => console.error('Play main error:', err));
      fadeOutWarpAnimation();
      break;

    case 'PAUSE_MAIN':
      videoMain.pause();
      break;

    case 'RESUME_MAIN':
      cancelMainAudioFade();
      videoMain.play().catch(() => {});
      break;

    case 'START_WARP_OUT':
      fadeOutMainVideoAudio(550);
      startWarpAnimation('out', cmd.durationMs);
      setTimeout(() => {
        if (currentState !== 'WARPING_OUT') return;
        videoIdle.currentTime = 0;
        videoIdle.classList.add('active');
        videoMain.classList.remove('active');
        videoMain.pause();
        if (loadedIdlePath) videoIdle.play().catch(() => {});
      }, Math.floor((cmd.durationMs || 3600) * 0.4));
      break;

    case 'CHARGE_ABORTED':
      triggerMalfunctionEffect();
      break;

    case 'GO_IDLE':
      clearEngagedPanelHold();
      cancelMainAudioFade();
      fadeOutCustomSfx(700);
      if (warpMode === 'out') {
        if (!warpFadeTimer) fadeOutWarpAnimation();
      } else {
        stopWarpAnimation();
      }
      videoMain.pause();
      videoMain.currentTime = 0;
      videoIdle.classList.add('active');
      videoMain.classList.remove('active');
      if (loadedIdlePath && videoIdle.paused) videoIdle.play().catch(() => {});
      break;
  }
});

// Keyboard fallback on projector window
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && currentState === 'IDLE') {
    e.preventDefault();
    window.spaceAPI.sendControlCommand('START_MISSION');
  } else if (e.code === 'KeyR') {
    window.spaceAPI.sendControlCommand('RESET_IDLE');
  }
});

// ---------------------------------------------------------------------------
// 4-Corner Keystone & Rotation (2D Homography -> CSS matrix3d)
// ---------------------------------------------------------------------------
function solveLinearSystem(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) maxRow = k;
    }
    [A[i], A[maxRow]] = [A[maxRow], A[i]];
    [b[i], b[maxRow]] = [b[maxRow], b[i]];
    const pivot = A[i][i];
    if (Math.abs(pivot) < 1e-10) return null;
    for (let k = i + 1; k < n; k++) {
      const factor = A[k][i] / pivot;
      b[k] -= factor * b[i];
      for (let j = i; j < n; j++) {
        A[k][j] -= factor * A[i][j];
      }
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let j = i + 1; j < n; j++) sum -= A[i][j] * x[j];
    x[i] = sum / A[i][i];
  }
  return x;
}

function computeHomographyMatrix3d(src, dst) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinearSystem(A, b);
  if (!h) return '';
  const [h11, h12, h13, h21, h22, h23, h31, h32] = h;
  return `matrix3d(${h11}, ${h21}, 0, ${h31}, ${h12}, ${h22}, 0, ${h32}, 0, 0, 1, 0, ${h13}, ${h23}, 0, 1)`;
}

function rotatePoint(x, y, cx, cy, rad) {
  const dx = x - cx;
  const dy = y - cy;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

function applyProjectionMapping(pm) {
  if (!pm) {
    projectionWrap.style.transform = '';
    return;
  }
  const rot = Number(pm.rotateDeg) || 0;
  const tlX = Number(pm.tlX) || 0;
  const tlY = Number(pm.tlY) || 0;
  const trX = Number(pm.trX) || 0;
  const trY = Number(pm.trY) || 0;
  const blX = Number(pm.blX) || 0;
  const blY = Number(pm.blY) || 0;
  const brX = Number(pm.brX) || 0;
  const brY = Number(pm.brY) || 0;

  if (rot === 0 && tlX === 0 && tlY === 0 && trX === 0 && trY === 0 && blX === 0 && blY === 0 && brX === 0 && brY === 0) {
    projectionWrap.style.transform = '';
    return;
  }

  const w = window.innerWidth || 1920;
  const h = window.innerHeight || 1080;
  const cx = w / 2;
  const cy = h / 2;
  const rad = (rot * Math.PI) / 180;

  const src = [[0, 0], [w, 0], [0, h], [w, h]];
  const rTL = rotatePoint(0, 0, cx, cy, rad);
  const rTR = rotatePoint(w, 0, cx, cy, rad);
  const rBL = rotatePoint(0, h, cx, cy, rad);
  const rBR = rotatePoint(w, h, cx, cy, rad);

  const dst = [
    [rTL[0] + tlX, rTL[1] + tlY],
    [rTR[0] + trX, rTR[1] + trY],
    [rBL[0] + blX, rBL[1] + blY],
    [rBR[0] + brX, rBR[1] + brY],
  ];

  const m3d = computeHomographyMatrix3d(src, dst);
  if (m3d) {
    projectionWrap.style.transform = m3d;
  }
}

function getCornerDeltas(size, angleDeg) {
  const s = Math.max(0, Number(size) || 0);
  if (s <= 0) return [0, 0];
  const clampedAngle = Math.max(-40, Math.min(40, Number(angleDeg) || 0));
  const rad = ((45 + clampedAngle) * Math.PI) / 180;
  const dx = s * Math.SQRT2 * Math.cos(rad);
  const dy = s * Math.SQRT2 * Math.sin(rad);
  return [dx, dy];
}

function applyCornerMask(cm) {
  if (!cornerMaskSvg) return;
  if (!cm) {
    cornerMaskSvg.innerHTML = '';
    return;
  }

  const w = window.innerWidth || 1920;
  const h = window.innerHeight || 1080;
  const top = Math.max(0, Number(cm.top) || 0);
  const right = Math.max(0, Number(cm.right) || 0);
  const bottom = Math.max(0, Number(cm.bottom) || 0);
  const left = Math.max(0, Number(cm.left) || 0);

  const [tlDx, tlDy] = getCornerDeltas(cm.tlSize, cm.tlAngle);
  const [trDx, trDy] = getCornerDeltas(cm.trSize, cm.trAngle);
  const [blDx, blDy] = getCornerDeltas(cm.blSize, cm.blAngle);
  const [brDx, brDy] = getCornerDeltas(cm.brSize, cm.brAngle);

  const consoleHeight = Math.max(0, Number(cm.consoleHeight) || 0);
  const consoleTopWidth = Math.max(0, cm.consoleTopWidth !== undefined ? Number(cm.consoleTopWidth) : 420) || 0;
  const consoleBottomWidth = Math.max(0, cm.consoleBottomWidth !== undefined ? Number(cm.consoleBottomWidth) : 680) || 0;
  const consoleOffsetX = Number(cm.consoleOffsetX) || 0;

  if (
    top === 0 && right === 0 && bottom === 0 && left === 0 &&
    tlDx === 0 && trDx === 0 && blDx === 0 && brDx === 0 &&
    consoleHeight === 0
  ) {
    cornerMaskSvg.innerHTML = '';
    return;
  }

  cornerMaskSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const parts = [];

  // Straight edge crops
  if (top > 0) parts.push(`<rect x="0" y="0" width="${w}" height="${top}" fill="#000000"/>`);
  if (bottom > 0) parts.push(`<rect x="0" y="${h - bottom}" width="${w}" height="${bottom}" fill="#000000"/>`);
  if (left > 0) parts.push(`<rect x="0" y="0" width="${left}" height="${h}" fill="#000000"/>`);
  if (right > 0) parts.push(`<rect x="${w - right}" y="0" width="${right}" height="${h}" fill="#000000"/>`);

  // 4 Corner chamfered triangles anchored to inner cropped box
  const x0 = left;
  const y0 = top;
  const x1 = w - right;
  const y1 = h - bottom;

  if (tlDx > 0 || tlDy > 0) {
    parts.push(`<polygon points="${x0},${y0} ${x0 + tlDx},${y0} ${x0},${y0 + tlDy}" fill="#000000"/>`);
  }
  if (trDx > 0 || trDy > 0) {
    parts.push(`<polygon points="${x1},${y0} ${x1 - trDx},${y0} ${x1},${y0 + trDy}" fill="#000000"/>`);
  }
  if (blDx > 0 || blDy > 0) {
    parts.push(`<polygon points="${x0},${y1} ${x0 + blDx},${y1} ${x0},${y1 - blDy}" fill="#000000"/>`);
  }
  if (brDx > 0 || brDy > 0) {
    parts.push(`<polygon points="${x1},${y1} ${x1 - brDx},${y1} ${x1},${y1 - brDy}" fill="#000000"/>`);
  }

  // Bottom-center raised console trapezoid mask
  if (consoleHeight > 0 && (consoleTopWidth > 0 || consoleBottomWidth > 0)) {
    const cx = w / 2 + consoleOffsetX;
    const topY = Math.max(y0, y1 - consoleHeight);
    const tlX = cx - consoleTopWidth / 2;
    const trX = cx + consoleTopWidth / 2;
    const brX = cx + consoleBottomWidth / 2;
    const blX = cx - consoleBottomWidth / 2;
    parts.push(`<polygon points="${tlX},${topY} ${trX},${topY} ${brX},${h} ${blX},${h}" fill="#000000"/>`);
  }

  cornerMaskSvg.innerHTML = parts.join('');
}

window.addEventListener('resize', () => {
  applyProjectionMapping(currentConfig?.projectionMapping);
  applyCornerMask(currentConfig?.cornerMask);
});

// Initial load
window.spaceAPI.getSnapshot().then((snapshot) => {
  lastSnapshot = snapshot;
  currentState = snapshot.state;
  currentConfig = snapshot.config || {};
  syncVideosFromSnapshot(snapshot);
  applyProjectionMapping(currentConfig.projectionMapping);
  applyCornerMask(currentConfig.cornerMask);
  applyCornerMask(currentConfig.cornerMask);
  applyProjectionMapping(currentConfig.projectionMapping);
  updateHud(snapshot);
  updateIdleTelemetry(snapshot);
  if (currentState === 'IDLE' && loadedIdlePath) {
    videoIdle.play().catch(() => {});
  }
});
