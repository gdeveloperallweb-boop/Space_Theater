const wsStatus = document.getElementById('ws-status');
const badgeState = document.getElementById('badge-state');
const badgeArduino = document.getElementById('badge-arduino');
const btnToggleFullscreen = document.getElementById('btn-toggle-fullscreen');
const btnFocusProjector = document.getElementById('btn-focus-projector');
const livePreview = document.getElementById('live-preview');

const btnStart = document.getElementById('btn-start');
const btnPause = document.getElementById('btn-pause');
const btnWarpBack = document.getElementById('btn-warp-back');
const btnReset = document.getElementById('btn-reset');
const videoTime = document.getElementById('video-time');
const videoProgressBar = document.getElementById('video-progress-bar');

const sliderVolume = document.getElementById('slider-volume');
const valVolume = document.getElementById('val-volume');
const btnMute = document.getElementById('btn-mute');

const uploadIdle = document.getElementById('upload-idle');
const uploadMain = document.getElementById('upload-main');
const uploadStatus = document.getElementById('upload-status');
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

const btnResetKeystone = document.getElementById('btn-reset-keystone');
const PM_KEYS = ['rotateDeg', 'tlX', 'tlY', 'trX', 'trY', 'blX', 'blY', 'brX', 'brY'];
const pmControls = {
  rotateDeg: { range: document.getElementById('pm-rotate-range'), num: document.getElementById('pm-rotate-num') },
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

let ws = null;
let reconnectTimer = null;
let currentConfig = {};
let lastMediaKeyIdle = '';
let lastMediaKeyMain = '';

function formatTime(sec) {
  if (!sec || !Number.isFinite(sec)) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function sendMsg(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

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

  container.innerHTML = '';
  if (!files || !files.length) {
    const empty = document.createElement('div');
    empty.className = 'media-empty';
    empty.textContent = 'ยังไม่มีไฟล์ — กด "+ อัปโหลดไฟล์" เพื่อเพิ่มจากอุปกรณ์นี้';
    container.appendChild(empty);
    return;
  }

  for (const f of files) {
    const isActive = f.relPath === activeRelPath;
    const row = document.createElement('div');
    row.className = `media-item${isActive ? ' active' : ''}`;
    row.addEventListener('click', () => {
      sendMsg({ action: 'SET_ACTIVE_VIDEO', kind, relPath: f.relPath });
    });

    const thumb = document.createElement('img');
    thumb.className = 'media-thumb';
    if (f.hasThumb) {
      thumb.src = `/api/thumb?relPath=${encodeURIComponent(f.relPath)}`;
    }

    const nameEl = document.createElement('span');
    nameEl.className = 'media-name';
    nameEl.textContent = `${isActive ? '▶ ' : ''}${f.name}`;

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-danger btn-xs';
    delBtn.textContent = 'ลบ';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sendMsg({ action: 'REMOVE_VIDEO', kind, relPath: f.relPath });
    });

    row.appendChild(thumb);
    row.appendChild(nameEl);
    row.appendChild(delBtn);
    container.appendChild(row);
  }
}

function renderSnapshot(snapshot) {
  const { state, videoProgress, fsrRaw, fsrCharge, arduino, media, config } = snapshot;
  currentConfig = config || {};

  badgeState.textContent = state;
  badgeState.className = 'badge';
  if (state === 'IDLE') badgeState.classList.add('badge-idle');
  else if (state === 'WARPING_IN' || state === 'WARPING_OUT') badgeState.classList.add('badge-warp');
  else if (state === 'PLAYING') badgeState.classList.add('badge-playing');
  else if (state === 'PAUSED') badgeState.classList.add('badge-paused');

  if (arduino?.connected) {
    badgeArduino.textContent = `Arduino: ${arduino.port}`;
    badgeArduino.className = 'badge badge-online';
  } else {
    badgeArduino.textContent = arduino?.error ? `Arduino: ${arduino.error}` : 'Arduino: Offline';
    badgeArduino.className = 'badge badge-offline';
  }

  const hasMain = Boolean(media?.activeMainAbsPath);
  btnStart.disabled = state !== 'IDLE' || !hasMain;
  btnPause.disabled = state !== 'PLAYING' && state !== 'PAUSED';
  btnPause.textContent = state === 'PAUSED' ? '▶ Resume' : '⏸ Pause';
  btnWarpBack.disabled = state === 'IDLE' || state === 'WARPING_OUT';

  const cur = videoProgress?.currentTime || 0;
  const dur = videoProgress?.duration || 0;
  videoTime.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
  videoProgressBar.style.width = dur > 0 ? `${Math.min(100, (cur / dur) * 100)}%` : '0%';

  const volPct = Math.round((currentConfig.volume ?? 0.85) * 100);
  if (document.activeElement !== sliderVolume) sliderVolume.value = volPct;
  valVolume.textContent = `${volPct}%`;
  btnMute.textContent = currentConfig.muted ? '🔇 ปิดเสียง' : '🔊 ปกติ';

  chkIdleLoopAll.checked = Boolean(currentConfig.idleLoopAll);
  renderMediaList(listIdle, media?.idleFiles || [], currentConfig.activeIdleRelPath, 'idle');
  renderMediaList(listMain, media?.mainFiles || [], currentConfig.activeMainRelPath, 'main');

  if (document.activeElement !== inputWarpIn) inputWarpIn.value = currentConfig.warpInDurationMs ?? 4200;
  if (document.activeElement !== inputWarpOut) inputWarpOut.value = currentConfig.warpOutDurationMs ?? 3600;
  if (document.activeElement !== inputThreshold) inputThreshold.value = currentConfig.fsrThreshold ?? 250;
  if (document.activeElement !== inputHold) inputHold.value = currentConfig.fsrHoldMs ?? 500;

  fsrRawEl.textContent = fsrRaw ?? 0;
  fsrChargePct.textContent = `Charge: ${Math.round((fsrCharge || 0) * 100)}%`;
  fsrRawBar.style.width = `${Math.min(100, ((fsrRaw || 0) / 1023) * 100)}%`;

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
}

async function refreshComPorts() {
  try {
    const res = await fetch('/api/ports');
    const ports = await res.json();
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
  } catch (_) {}
}

async function refreshDisplays() {
  try {
    const res = await fetch('/api/displays');
    const displays = await res.json();
    selectDisplay.innerHTML = '';
    for (const d of displays) {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = `${d.label} (${d.width}x${d.height})${d.isPrimary ? ' [Primary]' : ''}`;
      if (d.id === currentConfig.projectorDisplayId) opt.selected = true;
      selectDisplay.appendChild(opt);
    }
  } catch (_) {}
}

async function uploadFiles(fileList, kind) {
  if (!fileList || !fileList.length) return;
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    uploadStatus.textContent = `กำลังอัปโหลด (${i + 1}/${fileList.length}): ${file.name}...`;
    try {
      const res = await fetch(`/api/upload?kind=${encodeURIComponent(kind)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      const json = await res.json();
      if (!json.ok) {
        uploadStatus.textContent = `อัปโหลดล้มเหลว: ${json.error || file.name}`;
        return;
      }
    } catch (err) {
      uploadStatus.textContent = `อัปโหลดล้มเหลว: ${err.message}`;
      return;
    }
  }
  uploadStatus.textContent = `อัปโหลดเสร็จสิ้น ${fileList.length} ไฟล์`;
  setTimeout(() => { uploadStatus.textContent = ''; }, 4000);
}

function connectWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.onopen = () => {
    wsStatus.textContent = 'Dev Connected';
    wsStatus.className = 'badge badge-online';
    refreshComPorts();
    refreshDisplays();
  };

  ws.onmessage = (evt) => {
    try {
      const msg = JSON.parse(evt.data);
      if (msg.type === 'state') {
        renderSnapshot(msg.data);
      } else if (msg.type === 'preview' && msg.dataUrl) {
        livePreview.src = msg.dataUrl;
      }
    } catch (_) {}
  };

  ws.onclose = () => {
    wsStatus.textContent = 'Disconnected';
    wsStatus.className = 'badge badge-offline';
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectWebSocket();
      }, 2000);
    }
  };

  ws.onerror = () => ws.close();
}

// Event Listeners
btnToggleFullscreen.addEventListener('click', () => sendMsg({ action: 'TOGGLE_FULLSCREEN' }));
btnFocusProjector.addEventListener('click', () => sendMsg({ action: 'REOPEN_PROJECTOR' }));
btnStart.addEventListener('click', () => sendMsg({ action: 'START_MISSION' }));
btnPause.addEventListener('click', () => sendMsg({ action: 'PAUSE_RESUME' }));
btnWarpBack.addEventListener('click', () => sendMsg({ action: 'WARP_BACK' }));
btnReset.addEventListener('click', () => sendMsg({ action: 'RESET_IDLE' }));

sliderVolume.addEventListener('input', (e) => {
  valVolume.textContent = `${e.target.value}%`;
  sendMsg({ action: 'SET_VOLUME', value: Number(e.target.value) / 100 });
});
btnMute.addEventListener('click', () => sendMsg({ action: 'TOGGLE_MUTE' }));

uploadIdle.addEventListener('change', (e) => {
  uploadFiles(e.target.files, 'idle');
  e.target.value = '';
});
uploadMain.addEventListener('change', (e) => {
  uploadFiles(e.target.files, 'main');
  e.target.value = '';
});

chkIdleLoopAll.addEventListener('change', () => {
  sendMsg({ action: 'UPDATE_CONFIG', partial: { idleLoopAll: chkIdleLoopAll.checked } });
});
inputWarpIn.addEventListener('change', () => {
  sendMsg({ action: 'UPDATE_CONFIG', partial: { warpInDurationMs: Math.max(1200, Number(inputWarpIn.value) || 4200) } });
});
inputWarpOut.addEventListener('change', () => {
  sendMsg({ action: 'UPDATE_CONFIG', partial: { warpOutDurationMs: Math.max(1200, Number(inputWarpOut.value) || 3600) } });
});

btnRefreshCom.addEventListener('click', refreshComPorts);
btnConnectCom.addEventListener('click', () => {
  if (selectCom.value) sendMsg({ action: 'CONNECT_ARDUINO', portPath: selectCom.value });
});
btnDisconnectCom.addEventListener('click', () => sendMsg({ action: 'DISCONNECT_ARDUINO' }));

inputThreshold.addEventListener('change', () => {
  sendMsg({ action: 'UPDATE_CONFIG', partial: { fsrThreshold: Math.max(50, Math.min(1000, Number(inputThreshold.value) || 250)) } });
});
inputHold.addEventListener('change', () => {
  sendMsg({ action: 'UPDATE_CONFIG', partial: { fsrHoldMs: Math.max(100, Number(inputHold.value) || 500) } });
});

let simInterval = null;
function startSimHold() {
  if (simInterval) return;
  const val = Math.min(1023, (currentConfig.fsrThreshold || 250) + 300);
  sendMsg({ action: 'SIMULATE_FSR', value: val });
  simInterval = setInterval(() => sendMsg({ action: 'SIMULATE_FSR', value: val }), 50);
}
function stopSimHold() {
  if (simInterval) {
    clearInterval(simInterval);
    simInterval = null;
    sendMsg({ action: 'SIMULATE_FSR', value: 0 });
  }
}
btnSimFsr.addEventListener('mousedown', startSimHold);
btnSimFsr.addEventListener('mouseup', stopSimHold);
btnSimFsr.addEventListener('mouseleave', stopSimHold);
btnSimFsr.addEventListener('touchstart', (e) => { e.preventDefault(); startSimHold(); });
btnSimFsr.addEventListener('touchend', stopSimHold);

btnRefreshDisplays.addEventListener('click', refreshDisplays);
selectDisplay.addEventListener('change', () => {
  sendMsg({ action: 'UPDATE_CONFIG', partial: { projectorDisplayId: Number(selectDisplay.value) } });
});
chkFullscreen.addEventListener('change', () => {
  sendMsg({ action: 'UPDATE_CONFIG', partial: { projectorFullscreen: chkFullscreen.checked } });
});

chkFxWarp.addEventListener('change', () => sendMsg({ action: 'UPDATE_CONFIG', partial: { fxWarpEnabled: chkFxWarp.checked } }));
chkHudEnabled.addEventListener('change', () => sendMsg({ action: 'UPDATE_CONFIG', partial: { hudEnabled: chkHudEnabled.checked } }));
chkFxTelemetry.addEventListener('change', () => sendMsg({ action: 'UPDATE_CONFIG', partial: { fxIdleTelemetryEnabled: chkFxTelemetry.checked } }));
chkFxMalfunction.addEventListener('change', () => sendMsg({ action: 'UPDATE_CONFIG', partial: { fxMalfunctionEnabled: chkFxMalfunction.checked } }));
inputHudOffset.addEventListener('input', () => {
  valHudOffset.textContent = inputHudOffset.value;
  sendMsg({ action: 'UPDATE_CONFIG', partial: { hudBottomOffset: Number(inputHudOffset.value) } });
});
inputHudOffsetX.addEventListener('input', () => {
  valHudOffsetX.textContent = inputHudOffsetX.value;
  sendMsg({ action: 'UPDATE_CONFIG', partial: { hudOffsetX: Number(inputHudOffsetX.value) } });
});
inputHudGap.addEventListener('input', () => {
  valHudGap.textContent = inputHudGap.value;
  sendMsg({ action: 'UPDATE_CONFIG', partial: { hudPanelGap: Number(inputHudGap.value) } });
});
inputHudScale.addEventListener('input', () => {
  valHudScale.textContent = inputHudScale.value;
  sendMsg({ action: 'UPDATE_CONFIG', partial: { hudScale: Number(inputHudScale.value) } });
});
btnResetHudLayout.addEventListener('click', () => {
  const defaults = { hudBottomOffset: 48, hudOffsetX: 0, hudPanelGap: 18, hudScale: 100 };
  Object.assign(currentConfig, defaults);
  sendMsg({ action: 'UPDATE_CONFIG', partial: defaults });
});

for (const k of PM_KEYS) {
  const { range, num } = pmControls[k];
  const commit = (raw) => {
    const v = Number(raw) || 0;
    range.value = v;
    num.value = v;
    const nextPm = { ...(currentConfig.projectionMapping || {}), [k]: v };
    currentConfig.projectionMapping = nextPm;
    sendMsg({ action: 'UPDATE_CONFIG', partial: { projectionMapping: nextPm } });
  };
  range.addEventListener('input', () => commit(range.value));
  num.addEventListener('change', () => commit(num.value));
}

btnResetKeystone.addEventListener('click', () => {
  const resetPm = { rotateDeg: 0, tlX: 0, tlY: 0, trX: 0, trY: 0, blX: 0, blY: 0, brX: 0, brY: 0 };
  currentConfig.projectionMapping = resetPm;
  sendMsg({ action: 'UPDATE_CONFIG', partial: { projectionMapping: resetPm } });
});

for (const k of CM_KEYS) {
  const { range, num } = cmControls[k];
  const commit = (raw) => {
    const v = Number(raw) || 0;
    range.value = v;
    num.value = v;
    const nextCm = { ...(currentConfig.cornerMask || {}), [k]: v };
    currentConfig.cornerMask = nextCm;
    sendMsg({ action: 'UPDATE_CONFIG', partial: { cornerMask: nextCm } });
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
  sendMsg({ action: 'UPDATE_CONFIG', partial: { cornerMask: octCm } });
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
  sendMsg({ action: 'UPDATE_CONFIG', partial: { cornerMask: resetCm } });
});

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
    try { localStorage.setItem('spaceTheaterDevTab', valid); } catch (_) {}
  };

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => applyTab(btn.dataset.tab));
  });

  let saved = 'control';
  try { saved = localStorage.getItem('spaceTheaterDevTab') || 'control'; } catch (_) {}
  applyTab(saved);
}

initCategoryTabs();
connectWebSocket();
