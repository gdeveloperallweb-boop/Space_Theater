const badgeState = document.getElementById('badge-state');
const badgeArduino = document.getElementById('badge-arduino');
const btnToggleFullscreen = document.getElementById('btn-toggle-fullscreen');
const btnFocusProjector = document.getElementById('btn-focus-projector');

const btnStart = document.getElementById('btn-start');
const btnPause = document.getElementById('btn-pause');
const btnWarpBack = document.getElementById('btn-warp-back');
const btnReset = document.getElementById('btn-reset');
const videoTime = document.getElementById('video-time');
const videoProgressBar = document.getElementById('video-progress-bar');

const sliderVolume = document.getElementById('slider-volume');
const valVolume = document.getElementById('val-volume');
const btnMute = document.getElementById('btn-mute');

const btnAddIdle = document.getElementById('btn-add-idle');
const btnAddMain = document.getElementById('btn-add-main');
const btnOpenIdleDir = document.getElementById('btn-open-idle-dir');
const btnOpenMainDir = document.getElementById('btn-open-main-dir');
const chkIdleLoopAll = document.getElementById('chk-idle-loop-all');
const listIdle = document.getElementById('list-idle');
const listMain = document.getElementById('list-main');
const inputWarpIn = document.getElementById('input-warp-in');
const inputWarpOut = document.getElementById('input-warp-out');

const selectCom = document.getElementById('select-com');
const btnRefreshCom = document.getElementById('btn-refresh-com');
const btnConnectCom = document.getElementById('btn-connect-com');
const btnDisconnectCom = document.getElementById('btn-disconnect-com');
const fsrRawEl = document.getElementById('fsr-raw');
const fsrChargePct = document.getElementById('fsr-charge-pct');
const fsrRawBar = document.getElementById('fsr-raw-bar');
const inputThreshold = document.getElementById('input-threshold');
const inputHold = document.getElementById('input-hold');
const btnSimFsr = document.getElementById('btn-sim-fsr');

const selectDisplay = document.getElementById('select-display');
const btnRefreshDisplays = document.getElementById('btn-refresh-displays');
const chkFullscreen = document.getElementById('chk-fullscreen');

const chkFxWarp = document.getElementById('chk-fx-warp');
const chkHudEnabled = document.getElementById('chk-hud-enabled');
const chkFxTelemetry = document.getElementById('chk-fx-telemetry');
const chkFxMalfunction = document.getElementById('chk-fx-malfunction');
const inputHudOffset = document.getElementById('input-hud-offset');
const valHudOffset = document.getElementById('val-hud-offset');
const inputHudOffsetX = document.getElementById('input-hud-offset-x');
const valHudOffsetX = document.getElementById('val-hud-offset-x');
const inputHudGap = document.getElementById('input-hud-gap');
const valHudGap = document.getElementById('val-hud-gap');
const inputHudScale = document.getElementById('input-hud-scale');
const valHudScale = document.getElementById('val-hud-scale');
const btnResetHudLayout = document.getElementById('btn-reset-hud-layout');
const btnOpenSfxDir = document.getElementById('btn-open-sfx-dir');
const sfxStatus = document.getElementById('sfx-status');

const btnResetKeystone = document.getElementById('btn-reset-keystone');
const PM_KEYS = ['rotateDeg', 'tlX', 'tlY', 'trX', 'trY', 'blX', 'blY', 'brX', 'brY'];
const pmControls = {
  rotateDeg: {
    range: document.getElementById('pm-rotate-range'),
    num: document.getElementById('pm-rotate-num'),
  },
  tlX: { range: document.getElementById('pm-tlX-range'), num: document.getElementById('pm-tlX-num') },
  tlY: { range: document.getElementById('pm-tlY-range'), num: document.getElementById('pm-tlY-num') },
  trX: { range: document.getElementById('pm-trX-range'), num: document.getElementById('pm-trX-num') },
  trY: { range: document.getElementById('pm-trY-range'), num: document.getElementById('pm-trY-num') },
  blX: { range: document.getElementById('pm-blX-range'), num: document.getElementById('pm-blX-num') },
  blY: { range: document.getElementById('pm-blY-range'), num: document.getElementById('pm-blY-num') },
  brX: { range: document.getElementById('pm-brX-range'), num: document.getElementById('pm-brX-num') },
  brY: { range: document.getElementById('pm-brY-range'), num: document.getElementById('pm-brY-num') },
};

const btnPresetOctagon = document.getElementById('btn-preset-octagon');
const btnResetMask = document.getElementById('btn-reset-mask');
const CM_KEYS = [
  'top', 'bottom', 'left', 'right',
  'tlSize', 'tlAngle', 'trSize', 'trAngle',
  'blSize', 'blAngle', 'brSize', 'brAngle',
  'consoleHeight', 'consoleTopWidth', 'consoleBottomWidth', 'consoleOffsetX',
];
const CM_DEFAULTS = { consoleTopWidth: 420, consoleBottomWidth: 680 };
const cmControls = {};
for (const k of CM_KEYS) {
  cmControls[k] = {
    range: document.getElementById(`cm-${k}-range`),
    num: document.getElementById(`cm-${k}-num`),
  };
}

const livePreview = document.getElementById('live-preview');
const remoteQr = document.getElementById('remote-qr');
const remoteUrl = document.getElementById('remote-url');
const devQr = document.getElementById('dev-qr');
const devUrl = document.getElementById('dev-url');

let currentConfig = {};

function formatTime(sec) {
  if (!sec || !Number.isFinite(sec)) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function updateStateBadge(state) {
  badgeState.textContent = state;
  badgeState.className = 'badge';
  if (state === 'IDLE') badgeState.classList.add('badge-idle');
  else if (state === 'WARPING_IN' || state === 'WARPING_OUT') badgeState.classList.add('badge-warp');
  else if (state === 'PLAYING') badgeState.classList.add('badge-playing');
  else if (state === 'PAUSED') badgeState.classList.add('badge-paused');
}

function toFileUrl(winPath) {
  if (!winPath) return '';
  return encodeURI(`file:///${winPath.replace(/\\/g, '/')}`).replace(/#/g, '%23');
}

const thumbQueue = [];
let thumbBusy = false;
const thumbRequested = new Set();

function enqueueMissingThumbs(files) {
  for (const f of files || []) {
    if (!f.hasThumb && !thumbRequested.has(f.relPath)) {
      thumbRequested.add(f.relPath);
      thumbQueue.push(f);
    }
  }
  processThumbQueue();
}

function processThumbQueue() {
  if (thumbBusy || !thumbQueue.length) return;
  thumbBusy = true;
  const item = thumbQueue.shift();

  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'metadata';
  video.src = toFileUrl(item.absPath);

  const cleanup = () => {
    video.removeAttribute('src');
    video.load();
    thumbBusy = false;
    processThumbQueue();
  };

  video.addEventListener('loadeddata', () => {
    const targetTime = Number.isFinite(video.duration) && video.duration > 1.5 ? 1.2 : 0.1;
    video.currentTime = targetTime;
  });

  video.addEventListener('seeked', () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 135;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      window.spaceAPI.saveThumb(item.relPath, dataUrl);
    } catch (_) {}
    cleanup();
  });

  video.addEventListener('error', cleanup);
}

let lastMediaKeyIdle = '';
let lastMediaKeyMain = '';

function renderMediaList(container, files, activeRelPath, kind) {
  const key = JSON.stringify({
    files: (files || []).map((f) => `${f.relPath}:${f.hasThumb ? 1 : 0}`),
    activeRelPath,
  });
  if (kind === 'idle') {
    if (key === lastMediaKeyIdle) return;
    lastMediaKeyIdle = key;
  } else {
    if (key === lastMediaKeyMain) return;
    lastMediaKeyMain = key;
  }

  enqueueMissingThumbs(files);

  container.innerHTML = '';
  if (!files || !files.length) {
    const empty = document.createElement('div');
    empty.className = 'media-empty';
    empty.textContent = 'ยังไม่มีไฟล์ — กด "+ เพิ่มไฟล์" หรือวางไฟล์ลงในโฟลเดอร์';
    container.appendChild(empty);
    return;
  }

  for (const f of files) {
    const isActive = f.relPath === activeRelPath;
    const row = document.createElement('div');
    row.className = `media-item${isActive ? ' active' : ''}`;
    row.title = `คลิกเพื่อเลือกเล่น: ${f.name}`;
    row.addEventListener('click', () => {
      window.spaceAPI.setActiveVideo(kind, f.relPath);
    });

    const thumbEl = document.createElement('img');
    thumbEl.className = 'media-thumb';
    if (f.hasThumb && f.thumbAbsPath) {
      thumbEl.src = `${toFileUrl(f.thumbAbsPath)}?t=${Date.now()}`;
    }

    const nameEl = document.createElement('span');
    nameEl.className = 'media-name';
    nameEl.textContent = `${isActive ? '▶ ' : ''}${f.name}`;

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-danger btn-xs';
    delBtn.textContent = 'ลบ';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.spaceAPI.removeVideo(kind, f.relPath);
    });

    row.appendChild(thumbEl);
    row.appendChild(nameEl);
    row.appendChild(delBtn);
    container.appendChild(row);
  }
}

function renderSnapshot(snapshot) {
  const { state, videoProgress, fsrRaw, fsrCharge, arduino, remoteUrl: url, remoteQrDataUrl, devUrl: dUrl, devQrDataUrl, media, config } = snapshot;
  currentConfig = config || {};

  updateStateBadge(state);

  // Arduino badge
  if (arduino.connected) {
    badgeArduino.textContent = `Arduino: ${arduino.port}`;
    badgeArduino.className = 'badge badge-online';
  } else {
    badgeArduino.textContent = arduino.error ? `Arduino: ${arduino.error}` : 'Arduino: Offline';
    badgeArduino.className = 'badge badge-offline';
  }

  // Control buttons availability
  const hasMain = Boolean(media?.activeMainAbsPath);
  btnStart.disabled = state !== 'IDLE' || !hasMain;
  btnPause.disabled = state !== 'PLAYING' && state !== 'PAUSED';
  btnPause.textContent = state === 'PAUSED' ? '▶ Resume' : '⏸ Pause';
  btnWarpBack.disabled = state === 'IDLE' || state === 'WARPING_OUT';

  // Video progress
  const cur = videoProgress?.currentTime || 0;
  const dur = videoProgress?.duration || 0;
  videoTime.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
  videoProgressBar.style.width = dur > 0 ? `${Math.min(100, (cur / dur) * 100)}%` : '0%';

  // Volume
  const volPct = Math.round((currentConfig.volume ?? 0.85) * 100);
  sliderVolume.value = volPct;
  valVolume.textContent = `${volPct}%`;
  btnMute.textContent = currentConfig.muted ? '🔇 ปิดเสียง' : '🔊 ปกติ';

  // Portable media lists
  chkIdleLoopAll.checked = Boolean(currentConfig.idleLoopAll);
  renderMediaList(listIdle, media?.idleFiles || [], currentConfig.activeIdleRelPath, 'idle');
  renderMediaList(listMain, media?.mainFiles || [], currentConfig.activeMainRelPath, 'main');

  // Sync inputs only when not actively focused
  if (document.activeElement !== inputWarpIn) inputWarpIn.value = currentConfig.warpInDurationMs ?? 4200;
  if (document.activeElement !== inputWarpOut) inputWarpOut.value = currentConfig.warpOutDurationMs ?? 3600;
  if (document.activeElement !== inputThreshold) inputThreshold.value = currentConfig.fsrThreshold ?? 250;
  if (document.activeElement !== inputHold) inputHold.value = currentConfig.fsrHoldMs ?? 500;

  // FSR live meter
  fsrRawEl.textContent = fsrRaw ?? 0;
  fsrChargePct.textContent = `Charge: ${Math.round((fsrCharge || 0) * 100)}%`;
  fsrRawBar.style.width = `${Math.min(100, ((fsrRaw || 0) / 1023) * 100)}%`;

  // Display & Screen Effects
  const isFs = Boolean(currentConfig.projectorFullscreen);
  chkFullscreen.checked = isFs;
  btnToggleFullscreen.textContent = isFs ? '⛶ ออกจากเต็มจอ' : '⛶ เต็มจอ';
  chkFxWarp.checked = currentConfig.fxWarpEnabled !== false;
  chkHudEnabled.checked = currentConfig.hudEnabled !== false;
  chkFxTelemetry.checked = currentConfig.fxIdleTelemetryEnabled !== false;
  chkFxMalfunction.checked = currentConfig.fxMalfunctionEnabled !== false;
  inputHudOffset.value = currentConfig.hudBottomOffset ?? 48;
  valHudOffset.textContent = currentConfig.hudBottomOffset ?? 48;
  inputHudOffsetX.value = currentConfig.hudOffsetX ?? 0;
  valHudOffsetX.textContent = currentConfig.hudOffsetX ?? 0;
  inputHudGap.value = currentConfig.hudPanelGap ?? 18;
  valHudGap.textContent = currentConfig.hudPanelGap ?? 18;
  inputHudScale.value = currentConfig.hudScale ?? 100;
  valHudScale.textContent = currentConfig.hudScale ?? 100;

  const pm = currentConfig.projectionMapping || {};
  for (const k of PM_KEYS) {
    const val = pm[k] ?? 0;
    if (document.activeElement !== pmControls[k].range) pmControls[k].range.value = val;
    if (document.activeElement !== pmControls[k].num) pmControls[k].num.value = val;
  }

  const cm = currentConfig.cornerMask || {};
  for (const k of CM_KEYS) {
    const val = cm[k] ?? CM_DEFAULTS[k] ?? 0;
    if (document.activeElement !== cmControls[k].range) cmControls[k].range.value = val;
    if (document.activeElement !== cmControls[k].num) cmControls[k].num.value = val;
  }

  const sfx = media?.sfx || {};
  const activeSfx = [
    sfx.warpInAbsPath ? 'warp_in' : null,
    sfx.warpOutAbsPath ? 'warp_out' : null,
    sfx.malfunctionAbsPath ? 'malfunction' : null,
  ].filter(Boolean);
  sfxStatus.textContent = activeSfx.length
    ? `ใช้ไฟล์เสียงเอง: ${activeSfx.join(', ')}`
    : 'ใช้เสียงสังเคราะห์ในตัว (วาง warp_in / warp_out / malfunction ใน media/sfx/)';

  // Remote URL & QR
  if (url) remoteUrl.textContent = url;
  if (remoteQrDataUrl) remoteQr.src = remoteQrDataUrl;
  if (dUrl) devUrl.textContent = dUrl;
  if (devQrDataUrl) devQr.src = devQrDataUrl;
}

async function refreshComPorts() {
  const ports = await window.spaceAPI.listPorts();
  selectCom.innerHTML = '';
  if (!ports.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '-- ไม่พบ COM Port --';
    selectCom.appendChild(opt);
    return;
  }
  for (const p of ports) {
    const opt = document.createElement('option');
    opt.value = p.path;
    opt.textContent = p.friendlyName;
    if (p.path === currentConfig.comPort) opt.selected = true;
    selectCom.appendChild(opt);
  }
}

async function refreshDisplays() {
  const displays = await window.spaceAPI.getDisplays();
  selectDisplay.innerHTML = '';
  for (const d of displays) {
    const opt = document.createElement('option');
    opt.value = d.id;
    opt.textContent = `${d.label} (${d.width}x${d.height})${d.isPrimary ? ' [Primary]' : ''}`;
    if (d.id === currentConfig.projectorDisplayId) opt.selected = true;
    selectDisplay.appendChild(opt);
  }
}

// ---------------------------------------------------------------------------
// Event Listeners
// ---------------------------------------------------------------------------
btnToggleFullscreen.addEventListener('click', () => {
  window.spaceAPI.updateConfig({ projectorFullscreen: !currentConfig.projectorFullscreen });
});
btnFocusProjector.addEventListener('click', () => window.spaceAPI.sendControlCommand('REOPEN_PROJECTOR'));
btnStart.addEventListener('click', () => window.spaceAPI.sendControlCommand('START_MISSION'));
btnPause.addEventListener('click', () => window.spaceAPI.sendControlCommand('PAUSE_RESUME'));
btnWarpBack.addEventListener('click', () => window.spaceAPI.sendControlCommand('WARP_BACK'));
btnReset.addEventListener('click', () => window.spaceAPI.sendControlCommand('RESET_IDLE'));

sliderVolume.addEventListener('input', (e) => {
  const v = Number(e.target.value) / 100;
  valVolume.textContent = `${e.target.value}%`;
  window.spaceAPI.updateConfig({ volume: v });
});

btnMute.addEventListener('click', () => {
  window.spaceAPI.updateConfig({ muted: !currentConfig.muted });
});

btnAddIdle.addEventListener('click', () => window.spaceAPI.addVideos('idle'));
btnAddMain.addEventListener('click', () => window.spaceAPI.addVideos('main'));
btnOpenIdleDir.addEventListener('click', () => window.spaceAPI.openMediaFolder('idle'));
btnOpenMainDir.addEventListener('click', () => window.spaceAPI.openMediaFolder('main'));
chkIdleLoopAll.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ idleLoopAll: chkIdleLoopAll.checked });
});

inputWarpIn.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ warpInDurationMs: Math.max(1200, Number(inputWarpIn.value) || 4200) });
});
inputWarpOut.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ warpOutDurationMs: Math.max(1200, Number(inputWarpOut.value) || 3600) });
});

btnRefreshCom.addEventListener('click', refreshComPorts);
btnConnectCom.addEventListener('click', () => {
  if (selectCom.value) window.spaceAPI.connectArduino(selectCom.value);
});
btnDisconnectCom.addEventListener('click', () => window.spaceAPI.disconnectArduino());

inputThreshold.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ fsrThreshold: Math.max(50, Math.min(1000, Number(inputThreshold.value) || 250)) });
});
inputHold.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ fsrHoldMs: Math.max(100, Number(inputHold.value) || 500) });
});

// Simulate FSR406 hold
let simInterval = null;
function startSimHold() {
  if (simInterval) return;
  const val = Math.min(1023, (currentConfig.fsrThreshold || 250) + 300);
  window.spaceAPI.sendControlCommand('SIMULATE_FSR', { value: val });
  simInterval = setInterval(() => {
    window.spaceAPI.sendControlCommand('SIMULATE_FSR', { value: val });
  }, 50);
}
function stopSimHold() {
  if (simInterval) {
    clearInterval(simInterval);
    simInterval = null;
    window.spaceAPI.sendControlCommand('SIMULATE_FSR', { value: 0 });
  }
}
btnSimFsr.addEventListener('mousedown', startSimHold);
btnSimFsr.addEventListener('mouseup', stopSimHold);
btnSimFsr.addEventListener('mouseleave', stopSimHold);

btnRefreshDisplays.addEventListener('click', refreshDisplays);
selectDisplay.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ projectorDisplayId: Number(selectDisplay.value) });
});
chkFullscreen.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ projectorFullscreen: chkFullscreen.checked });
});

chkFxWarp.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ fxWarpEnabled: chkFxWarp.checked });
});
chkHudEnabled.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ hudEnabled: chkHudEnabled.checked });
});
chkFxTelemetry.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ fxIdleTelemetryEnabled: chkFxTelemetry.checked });
});
chkFxMalfunction.addEventListener('change', () => {
  window.spaceAPI.updateConfig({ fxMalfunctionEnabled: chkFxMalfunction.checked });
});
inputHudOffset.addEventListener('input', () => {
  valHudOffset.textContent = inputHudOffset.value;
  window.spaceAPI.updateConfig({ hudBottomOffset: Number(inputHudOffset.value) });
});
inputHudOffsetX.addEventListener('input', () => {
  valHudOffsetX.textContent = inputHudOffsetX.value;
  window.spaceAPI.updateConfig({ hudOffsetX: Number(inputHudOffsetX.value) });
});
inputHudGap.addEventListener('input', () => {
  valHudGap.textContent = inputHudGap.value;
  window.spaceAPI.updateConfig({ hudPanelGap: Number(inputHudGap.value) });
});
inputHudScale.addEventListener('input', () => {
  valHudScale.textContent = inputHudScale.value;
  window.spaceAPI.updateConfig({ hudScale: Number(inputHudScale.value) });
});
btnResetHudLayout.addEventListener('click', () => {
  const defaults = { hudBottomOffset: 48, hudOffsetX: 0, hudPanelGap: 18, hudScale: 100 };
  Object.assign(currentConfig, defaults);
  window.spaceAPI.updateConfig(defaults);
});
btnOpenSfxDir.addEventListener('click', () => window.spaceAPI.openMediaFolder('sfx'));

for (const k of PM_KEYS) {
  const { range, num } = pmControls[k];
  const commit = (raw) => {
    const v = Number(raw) || 0;
    range.value = v;
    num.value = v;
    const nextPm = { ...(currentConfig.projectionMapping || {}), [k]: v };
    currentConfig.projectionMapping = nextPm;
    window.spaceAPI.updateConfig({ projectionMapping: nextPm });
  };
  range.addEventListener('input', () => commit(range.value));
  num.addEventListener('change', () => commit(num.value));
}

btnResetKeystone.addEventListener('click', () => {
  const resetPm = { rotateDeg: 0, tlX: 0, tlY: 0, trX: 0, trY: 0, blX: 0, blY: 0, brX: 0, brY: 0 };
  currentConfig.projectionMapping = resetPm;
  window.spaceAPI.updateConfig({ projectionMapping: resetPm });
});

for (const k of CM_KEYS) {
  const { range, num } = cmControls[k];
  const commit = (raw) => {
    const v = Number(raw) || 0;
    range.value = v;
    num.value = v;
    const nextCm = { ...(currentConfig.cornerMask || {}), [k]: v };
    currentConfig.cornerMask = nextCm;
    window.spaceAPI.updateConfig({ cornerMask: nextCm });
  };
  range.addEventListener('input', () => commit(range.value));
  num.addEventListener('change', () => commit(num.value));
}

btnPresetOctagon.addEventListener('click', () => {
  const octCm = {
    ...(currentConfig.cornerMask || {}),
    top: 0, right: 0, bottom: 0, left: 0,
    tlSize: 160, tlAngle: 0,
    trSize: 160, trAngle: 0,
    blSize: 160, blAngle: 0,
    brSize: 160, brAngle: 0,
  };
  currentConfig.cornerMask = octCm;
  window.spaceAPI.updateConfig({ cornerMask: octCm });
});

btnResetMask.addEventListener('click', () => {
  const resetCm = {
    top: 0, right: 0, bottom: 0, left: 0,
    tlSize: 0, tlAngle: 0,
    trSize: 0, trAngle: 0,
    blSize: 0, blAngle: 0,
    brSize: 0, brAngle: 0,
    consoleHeight: 0, consoleTopWidth: 420, consoleBottomWidth: 680, consoleOffsetX: 0,
  };
  currentConfig.cornerMask = resetCm;
  window.spaceAPI.updateConfig({ cornerMask: resetCm });
});

// ---------------------------------------------------------------------------
// Top Category Tabs
// ---------------------------------------------------------------------------
function initCategoryTabs() {
  const tabBtns = Array.from(document.querySelectorAll('#tab-nav .tab-btn'));
  const cards = Array.from(document.querySelectorAll('main.grid > section.card'));
  if (!tabBtns.length || !cards.length) return;

  const applyTab = (tab) => {
    const valid = tabBtns.some((b) => b.dataset.tab === tab) ? tab : 'control';
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === valid));

    const visibleCards = [];
    cards.forEach((c) => {
      const show = valid === 'all' || c.dataset.category === valid;
      c.classList.toggle('tab-hidden', !show);
      c.classList.remove('tab-span-full');
      if (show) visibleCards.push(c);
    });

    if (visibleCards.length === 1) {
      visibleCards[0].classList.add('tab-span-full');
    }
    try { localStorage.setItem('spaceTheaterTab', valid); } catch (_) {}
  };

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => applyTab(btn.dataset.tab));
  });

  let saved = 'control';
  try { saved = localStorage.getItem('spaceTheaterTab') || 'control'; } catch (_) {}
  applyTab(saved);
}

initCategoryTabs();

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
window.spaceAPI.onStateUpdate(renderSnapshot);
window.spaceAPI.onPreviewFrame((dataUrl) => {
  livePreview.src = dataUrl;
});

window.spaceAPI.getSnapshot().then(async (snapshot) => {
  renderSnapshot(snapshot);
  await refreshComPorts();
  await refreshDisplays();
});
