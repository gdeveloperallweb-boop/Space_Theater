const wsStatus = document.getElementById('ws-status');
const stateBadge = document.getElementById('state-badge');
const arduinoBadge = document.getElementById('arduino-badge');
const timeText = document.getElementById('time-text');
const progressFill = document.getElementById('progress-fill');
const fsrRawEl = document.getElementById('fsr-raw');
const fsrPctEl = document.getElementById('fsr-pct');
const fsrFill = document.getElementById('fsr-fill');

const livePreview = document.getElementById('live-preview');
const missionList = document.getElementById('mission-list');
const btnStart = document.getElementById('btn-start');
const btnPause = document.getElementById('btn-pause');
const btnWarpBack = document.getElementById('btn-warp-back');
const btnFullscreen = document.getElementById('btn-fullscreen');
const btnReset = document.getElementById('btn-reset');
const volSlider = document.getElementById('vol-slider');
const volPct = document.getElementById('vol-pct');
const btnMute = document.getElementById('btn-mute');

let ws = null;
let reconnectTimer = null;

function formatTime(sec) {
  if (!sec || !Number.isFinite(sec)) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function sendAction(action, extra = {}) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ action, ...extra }));
  }
}

let lastMissionKey = '';

function renderMissionGrid(mainFiles, activeMainRelPath, state) {
  const key = JSON.stringify({
    files: (mainFiles || []).map((f) => `${f.relPath}:${f.hasThumb ? 1 : 0}`),
    activeMainRelPath,
    disabled: state !== 'IDLE',
  });
  if (key === lastMissionKey) return;
  lastMissionKey = key;

  missionList.innerHTML = '';
  if (!mainFiles || !mainFiles.length) {
    const empty = document.createElement('div');
    empty.style.cssText = 'grid-column: span 2; color: #94a3b8; font-size: 0.84rem;';
    empty.textContent = '-- ยังไม่มีไฟล์ภารกิจ --';
    missionList.appendChild(empty);
    return;
  }

  for (const f of mainFiles) {
    const isActive = f.relPath === activeMainRelPath;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `mission-card${isActive ? ' active' : ''}`;
    card.disabled = state !== 'IDLE';
    card.addEventListener('click', () => {
      sendAction('SELECT_MAIN_VIDEO', { relPath: f.relPath });
    });

    const thumb = document.createElement('img');
    thumb.className = 'mission-thumb';
    if (f.hasThumb) {
      thumb.src = `/api/thumb?relPath=${encodeURIComponent(f.relPath)}`;
    }

    const title = document.createElement('div');
    title.className = 'mission-name';
    title.textContent = `${isActive ? '▶ ' : ''}${f.name}`;

    card.appendChild(thumb);
    card.appendChild(title);
    missionList.appendChild(card);
  }
}

function renderState(data) {
  const { state, videoProgress, fsrRaw, fsrCharge, arduino, volume, muted, projectorFullscreen, hasMainVideo, mainFiles, activeMainRelPath } = data;
  if (typeof projectorFullscreen === 'boolean') {
    btnFullscreen.textContent = projectorFullscreen ? '⛶ ออกจากเต็มจอ' : '⛶ เต็มจอ';
  }

  if (Array.isArray(mainFiles)) {
    renderMissionGrid(mainFiles, activeMainRelPath, state);
  }

  stateBadge.textContent = state;
  stateBadge.className = 'pill';
  if (state === 'IDLE') stateBadge.classList.add('pill-idle');
  else if (state === 'WARPING_IN' || state === 'WARPING_OUT') stateBadge.classList.add('pill-warp');
  else if (state === 'PLAYING') stateBadge.classList.add('pill-playing');
  else if (state === 'PAUSED') stateBadge.classList.add('pill-paused');

  if (arduino && arduino.connected) {
    arduinoBadge.textContent = `Connected (${arduino.port})`;
    arduinoBadge.className = 'pill pill-online';
  } else {
    arduinoBadge.textContent = 'Offline';
    arduinoBadge.className = 'pill pill-offline';
  }

  btnStart.disabled = state !== 'IDLE' || !hasMainVideo;
  btnPause.disabled = state !== 'PLAYING' && state !== 'PAUSED';
  btnPause.textContent = state === 'PAUSED' ? '▶ Resume' : '⏸ Pause / Resume';
  btnWarpBack.disabled = state === 'IDLE' || state === 'WARPING_OUT';

  const cur = videoProgress?.currentTime || 0;
  const dur = videoProgress?.duration || 0;
  timeText.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
  progressFill.style.width = dur > 0 ? `${Math.min(100, (cur / dur) * 100)}%` : '0%';

  fsrRawEl.textContent = fsrRaw ?? 0;
  const chargePct = Math.round((fsrCharge || 0) * 100);
  fsrPctEl.textContent = `${chargePct}%`;
  fsrFill.style.width = `${chargePct}%`;

  const vPct = Math.round((volume ?? 0.85) * 100);
  if (document.activeElement !== volSlider) {
    volSlider.value = vPct;
  }
  volPct.textContent = `${vPct}%`;
  btnMute.textContent = muted ? '🔇 ปิดเสียง' : '🔊 ปกติ';
}

function connectWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.onopen = () => {
    wsStatus.textContent = 'Connected';
    wsStatus.className = 'pill pill-online';
  };

  ws.onmessage = (evt) => {
    try {
      const msg = JSON.parse(evt.data);
      if (msg.type === 'state') {
        renderState(msg.data);
      } else if (msg.type === 'preview' && msg.dataUrl) {
        livePreview.src = msg.dataUrl;
      }
    } catch (_) {}
  };

  ws.onclose = () => {
    wsStatus.textContent = 'Disconnected';
    wsStatus.className = 'pill pill-offline';
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectWebSocket();
      }, 2000);
    }
  };

  ws.onerror = () => {
    ws.close();
  };
}

btnStart.addEventListener('click', () => sendAction('START_MISSION'));
btnPause.addEventListener('click', () => sendAction('PAUSE_RESUME'));
btnWarpBack.addEventListener('click', () => sendAction('WARP_BACK'));
btnFullscreen.addEventListener('click', () => sendAction('TOGGLE_FULLSCREEN'));
btnReset.addEventListener('click', () => sendAction('RESET_IDLE'));
btnMute.addEventListener('click', () => sendAction('TOGGLE_MUTE'));

volSlider.addEventListener('input', (e) => {
  const v = Number(e.target.value) / 100;
  volPct.textContent = `${e.target.value}%`;
  sendAction('SET_VOLUME', { value: v });
});

connectWebSocket();
