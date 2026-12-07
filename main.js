const { app, BrowserWindow, ipcMain, dialog, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

// ---------------------------------------------------------------------------
// Portable Paths & Configuration (Stored alongside the application)
// ---------------------------------------------------------------------------
const APP_ROOT = app.isPackaged
  ? (process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath))
  : __dirname;
const CONFIG_PATH = path.join(APP_ROOT, 'space-theater-config.json');
const MEDIA_DIR = path.join(APP_ROOT, 'media');
const IDLE_MEDIA_DIR = path.join(MEDIA_DIR, 'idle');
const MAIN_MEDIA_DIR = path.join(MEDIA_DIR, 'main');
const SFX_MEDIA_DIR = path.join(MEDIA_DIR, 'sfx');
const THUMBS_DIR = path.join(MEDIA_DIR, '.thumbs');
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.m4v']);
const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a'];

function ensureMediaDirs() {
  for (const dir of [MEDIA_DIR, IDLE_MEDIA_DIR, MAIN_MEDIA_DIR, SFX_MEDIA_DIR, THUMBS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

const DEFAULT_CONFIG = {
  activeIdleRelPath: '',
  activeMainRelPath: '',
  idleLoopAll: false,
  projectorDisplayId: null,
  projectorFullscreen: true,
  comPort: '',
  baudRate: 115200,
  fsrThreshold: 250,
  fsrHoldMs: 500,
  warpInDurationMs: 4200,
  warpOutDurationMs: 3600,
  volume: 0.85,
  muted: false,
  hudEnabled: true,
  fxWarpEnabled: true,
  fxIdleTelemetryEnabled: true,
  fxMalfunctionEnabled: true,
  hudBottomOffset: 48,
  hudOffsetX: 0,
  hudPanelGap: 18,
  hudScale: 100,
  hudText: 'SYSTEM READY — กดปุ่มที่คอนโซลค้างไว้เพื่อเริ่มภารกิจ',
  remotePort: 3000,
  devPort: 3001,
  projectionMapping: {
    rotateDeg: 0,
    tlX: 0, tlY: 0,
    trX: 0, trY: 0,
    blX: 0, blY: 0,
    brX: 0, brY: 0,
  },
  cornerMask: {
    top: 0, right: 0, bottom: 0, left: 0,
    tlSize: 0, tlAngle: 0,
    trSize: 0, trAngle: 0,
    blSize: 0, blAngle: 0,
    brSize: 0, brAngle: 0,
    consoleHeight: 0,
    consoleTopWidth: 420,
    consoleBottomWidth: 680,
    consoleOffsetX: 0,
  },
};

let config = {
  ...DEFAULT_CONFIG,
  projectionMapping: { ...DEFAULT_CONFIG.projectionMapping },
  cornerMask: { ...DEFAULT_CONFIG.cornerMask },
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      config = {
        ...DEFAULT_CONFIG,
        ...parsed,
        projectionMapping: {
          ...DEFAULT_CONFIG.projectionMapping,
          ...(parsed.projectionMapping || {}),
        },
        cornerMask: {
          ...DEFAULT_CONFIG.cornerMask,
          ...(parsed.cornerMask || {}),
        },
      };
    }
  } catch (err) {
    console.error('Failed to load config:', err);
    config = { ...DEFAULT_CONFIG };
  }
}

function saveConfig() {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to save config:', err);
  }
}

// ---------------------------------------------------------------------------
// Runtime State
// ---------------------------------------------------------------------------
let controlWindow = null;
let projectorWindow = null;

const runtime = {
  state: 'IDLE', // 'IDLE' | 'WARPING_IN' | 'PLAYING' | 'PAUSED' | 'WARPING_OUT'
  videoProgress: { currentTime: 0, duration: 0 },
  fsrRaw: 0,
  fsrCharge: 0, // 0..1
  arduino: {
    connected: false,
    port: '',
    error: null,
  },
  remoteUrl: '',
  remoteQrDataUrl: '',
  devUrl: '',
  devQrDataUrl: '',
};

let fsrHoldStart = null;
let fsrTriggeredInCurrentPress = false;
let warpTimer = null;

// ---------------------------------------------------------------------------
// Helpers: Network IP
// ---------------------------------------------------------------------------
function getLocalIpAddress() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

// ---------------------------------------------------------------------------
// Broadcast to Renderers & WebSocket Clients
// ---------------------------------------------------------------------------
let wss = null;
let devWss = null;

function getThumbAbsPath(relPath) {
  const safeName = relPath.replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(THUMBS_DIR, `${safeName}.jpg`);
}

function scanMediaFolder(kind) {
  ensureMediaDirs();
  const dir = kind === 'idle' ? IDLE_MEDIA_DIR : MAIN_MEDIA_DIR;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && VIDEO_EXTENSIONS.has(path.extname(e.name).toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => {
        const absPath = path.join(dir, e.name);
        const relPath = path.relative(APP_ROOT, absPath).replace(/\\/g, '/');
        const thumbAbsPath = getThumbAbsPath(relPath);
        const hasThumb = fs.existsSync(thumbAbsPath);
        return { name: e.name, relPath, absPath, thumbAbsPath, hasThumb };
      });
  } catch (err) {
    console.error(`Failed to scan ${kind} media folder:`, err);
    return [];
  }
}

function findCustomSfx(baseName) {
  for (const ext of AUDIO_EXTENSIONS) {
    const candidate = path.join(SFX_MEDIA_DIR, `${baseName}${ext}`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return '';
}

function getMediaSnapshot() {
  const idleFiles = scanMediaFolder('idle');
  const mainFiles = scanMediaFolder('main');

  let activeIdle = idleFiles.find((f) => f.relPath === config.activeIdleRelPath);
  if (!activeIdle && idleFiles.length > 0) {
    activeIdle = idleFiles[0];
    config.activeIdleRelPath = activeIdle.relPath;
    saveConfig();
  } else if (!activeIdle) {
    config.activeIdleRelPath = '';
  }

  let activeMain = mainFiles.find((f) => f.relPath === config.activeMainRelPath);
  if (!activeMain && mainFiles.length > 0) {
    activeMain = mainFiles[0];
    config.activeMainRelPath = activeMain.relPath;
    saveConfig();
  } else if (!activeMain) {
    config.activeMainRelPath = '';
  }

  return {
    idleFiles,
    mainFiles,
    activeIdleAbsPath: activeIdle ? activeIdle.absPath : '',
    activeMainAbsPath: activeMain ? activeMain.absPath : '',
    idleDir: IDLE_MEDIA_DIR,
    mainDir: MAIN_MEDIA_DIR,
    sfx: {
      warpInAbsPath: findCustomSfx('warp_in'),
      warpOutAbsPath: findCustomSfx('warp_out'),
      malfunctionAbsPath: findCustomSfx('malfunction'),
      sfxDir: SFX_MEDIA_DIR,
    },
  };
}

function getUniqueDestPath(dir, originalName) {
  const ext = path.extname(originalName);
  const base = path.basename(originalName, ext);
  let candidate = path.join(dir, originalName);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base}_${counter}${ext}`);
    counter++;
  }
  return candidate;
}

function getPublicSnapshot() {
  const media = getMediaSnapshot();
  return {
    state: runtime.state,
    videoProgress: runtime.videoProgress,
    fsrRaw: runtime.fsrRaw,
    fsrCharge: runtime.fsrCharge,
    arduino: runtime.arduino,
    remoteUrl: runtime.remoteUrl,
    remoteQrDataUrl: runtime.remoteQrDataUrl,
    devUrl: runtime.devUrl,
    devQrDataUrl: runtime.devQrDataUrl,
    media,
    config,
  };
}

function broadcastState(includeConfig = false) {
  const snapshot = getPublicSnapshot();
  if (controlWindow && !controlWindow.isDestroyed()) {
    controlWindow.webContents.send('app:state-update', snapshot);
  }
  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.webContents.send('app:state-update', snapshot);
  }
  if (wss) {
    const payload = JSON.stringify({
      type: 'state',
      data: includeConfig ? snapshot : {
        state: runtime.state,
        videoProgress: runtime.videoProgress,
        fsrRaw: runtime.fsrRaw,
        fsrCharge: runtime.fsrCharge,
        arduino: runtime.arduino,
        volume: config.volume,
        muted: config.muted,
        projectorFullscreen: Boolean(config.projectorFullscreen),
        hasIdleVideo: Boolean(snapshot.media.activeIdleAbsPath),
        hasMainVideo: Boolean(snapshot.media.activeMainAbsPath),
        activeIdleRelPath: config.activeIdleRelPath,
        idleFiles: snapshot.media.idleFiles.map((f) => ({ name: f.name, relPath: f.relPath, hasThumb: f.hasThumb })),
        activeMainRelPath: config.activeMainRelPath,
        mainFiles: snapshot.media.mainFiles.map((f) => ({ name: f.name, relPath: f.relPath, hasThumb: f.hasThumb })),
      },
    });
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(payload);
      }
    }
  }
  if (devWss) {
    const devPayload = JSON.stringify({ type: 'state', data: snapshot });
    for (const client of devWss.clients) {
      if (client.readyState === 1) {
        client.send(devPayload);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// State Machine Transitions
// ---------------------------------------------------------------------------
function clearWarpTimer() {
  if (warpTimer) {
    clearTimeout(warpTimer);
    warpTimer = null;
  }
}

function setState(newState) {
  runtime.state = newState;
  sendArduinoCommand(`STATE:${newState}`);
  broadcastState();
}

function startMission() {
  if (runtime.state !== 'IDLE') return;
  const media = getMediaSnapshot();
  if (!media.activeMainAbsPath || !fs.existsSync(media.activeMainAbsPath)) {
    console.warn('Cannot start mission: active main video is missing.');
    return;
  }

  clearWarpTimer();

  if (config.fxWarpEnabled === false) {
    runtime.fsrCharge = 0;
    setState('PLAYING');
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.webContents.send('projector:command', { action: 'PLAY_MAIN' });
    }
    return;
  }

  runtime.fsrCharge = 1;
  setState('WARPING_IN');

  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.webContents.send('projector:command', {
      action: 'START_WARP_IN',
      durationMs: config.warpInDurationMs,
    });
  }

  warpTimer = setTimeout(() => {
    runtime.fsrCharge = 0;
    setState('PLAYING');
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.webContents.send('projector:command', { action: 'PLAY_MAIN' });
    }
  }, config.warpInDurationMs);
}

function pauseOrResumeMission() {
  if (runtime.state === 'PLAYING') {
    setState('PAUSED');
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.webContents.send('projector:command', { action: 'PAUSE_MAIN' });
    }
  } else if (runtime.state === 'PAUSED') {
    setState('PLAYING');
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.webContents.send('projector:command', { action: 'RESUME_MAIN' });
    }
  }
}

function warpBackToIdle() {
  if (runtime.state === 'IDLE' || runtime.state === 'WARPING_OUT') return;
  clearWarpTimer();

  if (config.fxWarpEnabled === false) {
    resetToIdle();
    return;
  }

  runtime.fsrCharge = 0;
  setState('WARPING_OUT');

  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.webContents.send('projector:command', {
      action: 'START_WARP_OUT',
      durationMs: config.warpOutDurationMs,
    });
  }

  warpTimer = setTimeout(() => {
    resetToIdle();
  }, config.warpOutDurationMs);
}

function resetToIdle() {
  clearWarpTimer();
  runtime.fsrCharge = 0;
  runtime.videoProgress = { currentTime: 0, duration: 0 };
  fsrHoldStart = null;
  fsrTriggeredInCurrentPress = false;
  setState('IDLE');
  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.webContents.send('projector:command', { action: 'GO_IDLE' });
  }
}

// ---------------------------------------------------------------------------
// Arduino Serial Communication
// ---------------------------------------------------------------------------
let serialPort = null;
let serialParser = null;
let reconnectTimer = null;
let manualDisconnect = false;

function sendArduinoCommand(cmd) {
  if (serialPort && serialPort.isOpen) {
    serialPort.write(`${cmd}\n`, (err) => {
      if (err) console.error('Arduino write error:', err.message);
    });
  }
}

function handleFsrValue(rawVal) {
  const val = Math.max(0, Math.min(1023, Number(rawVal) || 0));
  runtime.fsrRaw = val;

  const canCharge = runtime.state === 'IDLE' || runtime.state === 'PLAYING' || runtime.state === 'PAUSED';
  if (!canCharge) {
    fsrHoldStart = null;
    // Keep trigger lock until visitor releases the sensor after warp
    if (val < config.fsrThreshold) {
      fsrTriggeredInCurrentPress = false;
    }
    if (runtime.fsrCharge !== 0) {
      runtime.fsrCharge = 0;
      broadcastState();
    }
    return;
  }

  const now = Date.now();
  if (val >= config.fsrThreshold) {
    if (!fsrTriggeredInCurrentPress) {
      if (fsrHoldStart === null) {
        fsrHoldStart = now;
      }
      const elapsed = now - fsrHoldStart;
      const charge = Math.min(1, elapsed / Math.max(100, config.fsrHoldMs));
      runtime.fsrCharge = charge;

      if (charge >= 1) {
        fsrTriggeredInCurrentPress = true;
        fsrHoldStart = null;
        if (runtime.state === 'IDLE') {
          startMission();
        } else {
          warpBackToIdle();
        }
        return;
      }
    }
  } else {
    if (!fsrTriggeredInCurrentPress && runtime.fsrCharge >= 0.08 && config.fxMalfunctionEnabled !== false) {
      if (projectorWindow && !projectorWindow.isDestroyed()) {
        projectorWindow.webContents.send('projector:command', { action: 'CHARGE_ABORTED' });
      }
    }
    fsrHoldStart = null;
    fsrTriggeredInCurrentPress = false;
    runtime.fsrCharge = 0;
  }

  broadcastState();
}

function connectArduino(portPath) {
  if (!portPath) return;
  manualDisconnect = false;
  disconnectArduino(false);

  try {
    serialPort = new SerialPort({
      path: portPath,
      baudRate: config.baudRate || 115200,
      autoOpen: false,
    });

    serialParser = serialPort.pipe(new ReadlineParser({ delimiter: '\n' }));

    serialPort.open((err) => {
      if (err) {
        runtime.arduino = { connected: false, port: portPath, error: err.message };
        broadcastState();
        scheduleReconnect();
        return;
      }
      runtime.arduino = { connected: true, port: portPath, error: null };
      sendArduinoCommand(`STATE:${runtime.state}`);
      broadcastState();
    });

    serialParser.on('data', (line) => {
      const msg = String(line).trim();
      if (!msg) return;
      if (msg.startsWith('FSR:')) {
        const val = parseInt(msg.slice(4), 10);
        handleFsrValue(val);
      } else if (msg === 'TRIGGER') {
        if (runtime.state === 'IDLE') {
          startMission();
        }
      }
    });

    serialPort.on('close', () => {
      runtime.arduino = { connected: false, port: portPath, error: manualDisconnect ? null : 'Disconnected' };
      broadcastState();
      if (!manualDisconnect) scheduleReconnect();
    });

    serialPort.on('error', (err) => {
      runtime.arduino = { connected: false, port: portPath, error: err.message };
      broadcastState();
    });
  } catch (err) {
    runtime.arduino = { connected: false, port: portPath, error: err.message };
    broadcastState();
  }
}

function disconnectArduino(isManual = true) {
  manualDisconnect = isManual;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (serialPort) {
    try {
      if (serialPort.isOpen) serialPort.close();
    } catch (_) {}
    serialPort = null;
    serialParser = null;
  }
  if (isManual) {
    runtime.arduino = { connected: false, port: '', error: null };
    runtime.fsrRaw = 0;
    runtime.fsrCharge = 0;
    broadcastState();
  }
}

function scheduleReconnect() {
  if (reconnectTimer || manualDisconnect || !config.comPort) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!manualDisconnect && config.comPort && !runtime.arduino.connected) {
      connectArduino(config.comPort);
    }
  }, 3000);
}

// ---------------------------------------------------------------------------
// Express + WebSocket Server (Mobile/Tablet Web Remote)
// ---------------------------------------------------------------------------
async function startRemoteServer() {
  const expressApp = express();
  expressApp.use(express.static(path.join(__dirname, 'remote')));

  expressApp.get('/api/thumb', (req, res) => {
    const relPath = String(req.query.relPath || '');
    if (!relPath) return res.status(400).end();
    const thumbPath = getThumbAbsPath(relPath);
    if (!fs.existsSync(thumbPath)) return res.status(404).end();
    res.sendFile(thumbPath);
  });

  const server = http.createServer(expressApp);
  wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    const snap = getPublicSnapshot();
    ws.send(JSON.stringify({
      type: 'state',
      data: {
        state: runtime.state,
        videoProgress: runtime.videoProgress,
        fsrRaw: runtime.fsrRaw,
        fsrCharge: runtime.fsrCharge,
        arduino: runtime.arduino,
        volume: config.volume,
        muted: config.muted,
        projectorFullscreen: Boolean(config.projectorFullscreen),
        hasIdleVideo: Boolean(snap.media.activeIdleAbsPath),
        hasMainVideo: Boolean(snap.media.activeMainAbsPath),
        activeIdleRelPath: config.activeIdleRelPath,
        idleFiles: snap.media.idleFiles.map((f) => ({ name: f.name, relPath: f.relPath, hasThumb: f.hasThumb })),
        activeMainRelPath: config.activeMainRelPath,
        mainFiles: snap.media.mainFiles.map((f) => ({ name: f.name, relPath: f.relPath, hasThumb: f.hasThumb })),
      },
    }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        switch (msg.action) {
          case 'START_MISSION':
            startMission();
            break;
          case 'PAUSE_RESUME':
            pauseOrResumeMission();
            break;
          case 'WARP_BACK':
            warpBackToIdle();
            break;
          case 'RESET_IDLE':
            resetToIdle();
            break;
          case 'SET_VOLUME':
            config.volume = Math.max(0, Math.min(1, Number(msg.value)));
            saveConfig();
            broadcastState(true);
            break;
          case 'TOGGLE_MUTE':
            config.muted = !config.muted;
            saveConfig();
            broadcastState(true);
            break;
          case 'TOGGLE_FULLSCREEN':
            updateConfigAndApply({ projectorFullscreen: !config.projectorFullscreen });
            break;
          case 'SELECT_IDLE_VIDEO':
            if (typeof msg.relPath === 'string' && runtime.state === 'IDLE') {
              updateConfigAndApply({ activeIdleRelPath: msg.relPath });
            }
            break;
          case 'SELECT_MAIN_VIDEO':
            if (typeof msg.relPath === 'string' && runtime.state === 'IDLE') {
              config.activeMainRelPath = msg.relPath;
              saveConfig();
              broadcastState(true);
            }
            break;
        }
      } catch (err) {
        console.error('Invalid WS message:', err);
      }
    });
  });

  const port = config.remotePort || 3000;
  server.listen(port, '0.0.0.0', async () => {
    const ip = getLocalIpAddress();
    runtime.remoteUrl = `http://${ip}:${port}`;
    try {
      runtime.remoteQrDataUrl = await QRCode.toDataURL(runtime.remoteUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#e2f1ff', light: '#0b1220' },
      });
    } catch (err) {
      console.error('QR generation failed:', err);
    }
    broadcastState(true);
  });
}

// ---------------------------------------------------------------------------
// Dev Remote Server (Port 3001 — Full Settings + File Upload + Preview)
// ---------------------------------------------------------------------------
function updateConfigAndApply(partial) {
  const displayChanged =
    partial.projectorDisplayId !== undefined && partial.projectorDisplayId !== config.projectorDisplayId;
  const fullscreenChanged =
    partial.projectorFullscreen !== undefined && partial.projectorFullscreen !== config.projectorFullscreen;

  config = { ...config, ...partial };
  saveConfig();

  if (displayChanged || fullscreenChanged) {
    positionProjectorWindow();
  }
  broadcastState(true);
  return config;
}

async function startDevServer() {
  const devApp = express();
  devApp.use(express.static(path.join(__dirname, 'remote-dev')));

  devApp.get('/api/thumb', (req, res) => {
    const relPath = String(req.query.relPath || '');
    if (!relPath) return res.status(400).end();
    const thumbPath = getThumbAbsPath(relPath);
    if (!fs.existsSync(thumbPath)) return res.status(404).end();
    res.sendFile(thumbPath);
  });

  devApp.get('/api/ports', async (_req, res) => {
    try {
      const ports = await SerialPort.list();
      res.json(ports.map((p) => ({
        path: p.path,
        manufacturer: p.manufacturer || '',
        friendlyName: p.friendlyName || p.path,
      })));
    } catch (_) {
      res.json([]);
    }
  });

  devApp.get('/api/displays', (_req, res) => {
    const primaryId = screen.getPrimaryDisplay().id;
    res.json(screen.getAllDisplays().map((d, idx) => ({
      id: d.id,
      label: d.label || `Display ${idx + 1}`,
      width: d.bounds.width,
      height: d.bounds.height,
      isPrimary: d.id === primaryId,
    })));
  });

  // Stream video file upload directly to media/idle or media/main
  devApp.post('/api/upload', (req, res) => {
    ensureMediaDirs();
    const kind = req.query.kind === 'idle' ? 'idle' : 'main';
    const rawName = decodeURIComponent(String(req.headers['x-file-name'] || req.query.filename || 'video.mp4'));
    const safeBaseName = path.basename(rawName).replace(/[<>:"/\\|?*]/g, '_') || 'video.mp4';
    const targetDir = kind === 'idle' ? IDLE_MEDIA_DIR : MAIN_MEDIA_DIR;
    const destPath = getUniqueDestPath(targetDir, safeBaseName);

    const writeStream = fs.createWriteStream(destPath);
    req.pipe(writeStream);

    writeStream.on('finish', () => {
      const relPath = path.relative(APP_ROOT, destPath).replace(/\\/g, '/');
      if (kind === 'idle' && !config.activeIdleRelPath) {
        config.activeIdleRelPath = relPath;
      } else if (kind === 'main' && !config.activeMainRelPath) {
        config.activeMainRelPath = relPath;
      }
      saveConfig();
      broadcastState(true);
      res.json({ ok: true, relPath, name: path.basename(destPath) });
    });

    writeStream.on('error', (err) => {
      console.error('Upload write error:', err);
      res.status(500).json({ ok: false, error: err.message });
    });
  });

  const devServer = http.createServer(devApp);
  devWss = new WebSocketServer({ server: devServer });

  devWss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'state', data: getPublicSnapshot() }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        switch (msg.action) {
          case 'START_MISSION':
            startMission();
            break;
          case 'PAUSE_RESUME':
            pauseOrResumeMission();
            break;
          case 'WARP_BACK':
            warpBackToIdle();
            break;
          case 'RESET_IDLE':
            resetToIdle();
            break;
          case 'REOPEN_PROJECTOR':
            if (!projectorWindow || projectorWindow.isDestroyed()) {
              createProjectorOnly();
            } else {
              positionProjectorWindow();
              projectorWindow.focus();
            }
            break;
          case 'SET_VOLUME':
            updateConfigAndApply({ volume: Math.max(0, Math.min(1, Number(msg.value))) });
            break;
          case 'TOGGLE_MUTE':
            updateConfigAndApply({ muted: !config.muted });
            break;
          case 'TOGGLE_FULLSCREEN':
            updateConfigAndApply({ projectorFullscreen: !config.projectorFullscreen });
            break;
          case 'SELECT_IDLE_VIDEO':
            if (typeof msg.relPath === 'string' && runtime.state === 'IDLE') {
              updateConfigAndApply({ activeIdleRelPath: msg.relPath });
            }
            break;
          case 'SELECT_MAIN_VIDEO':
            if (typeof msg.relPath === 'string' && runtime.state === 'IDLE') {
              updateConfigAndApply({ activeMainRelPath: msg.relPath });
            }
            break;
          case 'SET_ACTIVE_VIDEO':
            if (msg.kind === 'idle') updateConfigAndApply({ activeIdleRelPath: msg.relPath });
            else if (msg.kind === 'main') updateConfigAndApply({ activeMainRelPath: msg.relPath });
            break;
          case 'REMOVE_VIDEO': {
            const absPath = path.resolve(APP_ROOT, String(msg.relPath || ''));
            if (!absPath.startsWith(MEDIA_DIR)) break;
            if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
            const thumbPath = getThumbAbsPath(msg.relPath);
            if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
            if (msg.kind === 'idle' && config.activeIdleRelPath === msg.relPath) config.activeIdleRelPath = '';
            if (msg.kind === 'main' && config.activeMainRelPath === msg.relPath) config.activeMainRelPath = '';
            saveConfig();
            broadcastState(true);
            break;
          }
          case 'UPDATE_CONFIG':
            if (msg.partial && typeof msg.partial === 'object') {
              updateConfigAndApply(msg.partial);
            }
            break;
          case 'CONNECT_ARDUINO':
            if (msg.portPath) {
              config.comPort = msg.portPath;
              saveConfig();
              connectArduino(msg.portPath);
            }
            break;
          case 'DISCONNECT_ARDUINO':
            config.comPort = '';
            saveConfig();
            disconnectArduino(true);
            break;
          case 'SIMULATE_FSR':
            handleFsrValue(msg.value);
            break;
        }
      } catch (err) {
        console.error('Invalid Dev WS message:', err);
      }
    });
  });

  const devPort = config.devPort || 3001;
  devServer.listen(devPort, '0.0.0.0', async () => {
    const ip = getLocalIpAddress();
    runtime.devUrl = `http://${ip}:${devPort}`;
    try {
      runtime.devQrDataUrl = await QRCode.toDataURL(runtime.devUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#e2f1ff', light: '#0b1220' },
      });
    } catch (err) {
      console.error('Dev QR generation failed:', err);
    }
    broadcastState(true);
  });
}

// ---------------------------------------------------------------------------
// Live Projector Preview Capture Loop
// ---------------------------------------------------------------------------
let previewTimer = null;
let previewBusy = false;

function startPreviewLoop() {
  if (previewTimer) return;
  previewTimer = setInterval(async () => {
    if (previewBusy || !projectorWindow || projectorWindow.isDestroyed()) return;
    const hasControl = controlWindow && !controlWindow.isDestroyed();
    const hasWs = wss && wss.clients.size > 0;
    const hasDevWs = devWss && devWss.clients.size > 0;
    if (!hasControl && !hasWs && !hasDevWs) return;

    previewBusy = true;
    try {
      const image = await projectorWindow.webContents.capturePage();
      const resized = image.resize({ width: 420 });
      const dataUrl = `data:image/jpeg;base64,${resized.toJPEG(62).toString('base64')}`;

      if (hasControl) {
        controlWindow.webContents.send('app:preview-frame', dataUrl);
      }
      const wsPayload = JSON.stringify({ type: 'preview', dataUrl });
      if (hasWs) {
        for (const c of wss.clients) {
          if (c.readyState === 1) c.send(wsPayload);
        }
      }
      if (hasDevWs) {
        for (const c of devWss.clients) {
          if (c.readyState === 1) c.send(wsPayload);
        }
      }
    } catch (_) {
    } finally {
      previewBusy = false;
    }
  }, 420);
}

// ---------------------------------------------------------------------------
// Electron Windows
// ---------------------------------------------------------------------------
function getTargetProjectorDisplay() {
  const displays = screen.getAllDisplays();
  if (config.projectorDisplayId !== null) {
    const found = displays.find((d) => d.id === config.projectorDisplayId);
    if (found) return found;
  }
  const primary = screen.getPrimaryDisplay();
  const secondary = displays.find((d) => d.id !== primary.id);
  return secondary || primary;
}

function positionProjectorWindow() {
  if (!projectorWindow || projectorWindow.isDestroyed()) return;
  const target = getTargetProjectorDisplay();
  const { x, y, width, height } = target.bounds;

  if (config.projectorFullscreen) {
    projectorWindow.setFullScreen(false);
    projectorWindow.setBounds({ x, y, width, height });
    projectorWindow.setFullScreen(true);
  } else {
    projectorWindow.setFullScreen(false);
    projectorWindow.setBounds({
      x: x + 60,
      y: y + 60,
      width: Math.min(1280, Math.floor(width * 0.75)),
      height: Math.min(720, Math.floor(height * 0.75)),
    });
  }
}

const APP_ICON_PATH = path.join(__dirname, 'build', 'icon.png');

function createWindows() {
  const targetDisplay = getTargetProjectorDisplay();
  const primary = screen.getPrimaryDisplay();

  projectorWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: 1280,
    height: 720,
    title: 'Space Theater — Projector Output',
    icon: APP_ICON_PATH,
    backgroundColor: '#000000',
    frame: false,
    fullscreen: Boolean(config.projectorFullscreen),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false, // Allows loading local video files via file://
    },
  });

  projectorWindow.loadFile(path.join(__dirname, 'renderer', 'projector.html'));
  projectorWindow.once('ready-to-show', () => {
    positionProjectorWindow();
    projectorWindow.webContents.send('app:state-update', getPublicSnapshot());
  });

  controlWindow = new BrowserWindow({
    x: primary.workArea.x + 40,
    y: primary.workArea.y + 40,
    width: 1140,
    height: 780,
    minWidth: 960,
    minHeight: 640,
    title: 'Space Theater — Control Panel',
    icon: APP_ICON_PATH,
    backgroundColor: '#070b14',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  controlWindow.loadFile(path.join(__dirname, 'renderer', 'control.html'));
  controlWindow.once('ready-to-show', () => {
    controlWindow.webContents.send('app:state-update', getPublicSnapshot());
  });

  controlWindow.on('closed', () => {
    app.quit();
  });

  projectorWindow.on('closed', () => {
    projectorWindow = null;
  });
}

// ---------------------------------------------------------------------------
// IPC Handlers
// ---------------------------------------------------------------------------
function registerIpcHandlers() {
  ipcMain.handle('app:get-snapshot', () => getPublicSnapshot());

  ipcMain.handle('app:get-displays', () => {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, idx) => ({
      id: d.id,
      label: d.label || `Display ${idx + 1}`,
      width: d.bounds.width,
      height: d.bounds.height,
      isPrimary: d.id === primaryId,
    }));
  });

  ipcMain.handle('app:add-videos', async (_evt, kind) => {
    ensureMediaDirs();
    const targetDir = kind === 'idle' ? IDLE_MEDIA_DIR : MAIN_MEDIA_DIR;
    const result = await dialog.showOpenDialog(controlWindow, {
      title: kind === 'idle' ? 'เพิ่มไฟล์วิดีโอช่วงรอ (Idle)' : 'เพิ่มไฟล์วิดีโอภารกิจหลัก (Main Mission)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Video Files', extensions: ['mp4', 'webm', 'mov', 'mkv', 'm4v'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return [];

    const added = [];
    for (const srcPath of result.filePaths) {
      const destPath = getUniqueDestPath(targetDir, path.basename(srcPath));
      fs.copyFileSync(srcPath, destPath);
      const relPath = path.relative(APP_ROOT, destPath).replace(/\\/g, '/');
      added.push(relPath);
    }

    if (kind === 'idle' && !config.activeIdleRelPath && added.length > 0) {
      config.activeIdleRelPath = added[0];
    } else if (kind === 'main' && !config.activeMainRelPath && added.length > 0) {
      config.activeMainRelPath = added[0];
    }

    saveConfig();
    broadcastState(true);
    return added;
  });

  ipcMain.handle('app:set-active-video', (_evt, { kind, relPath }) => {
    if (kind === 'idle') config.activeIdleRelPath = relPath;
    else config.activeMainRelPath = relPath;
    saveConfig();
    broadcastState(true);
    return true;
  });

  ipcMain.handle('app:remove-video', (_evt, { kind, relPath }) => {
    const absPath = path.resolve(APP_ROOT, relPath);
    if (!absPath.startsWith(MEDIA_DIR)) return false;
    try {
      if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
    } catch (err) {
      console.error('Failed to delete video:', err);
      return false;
    }
    if (kind === 'idle' && config.activeIdleRelPath === relPath) config.activeIdleRelPath = '';
    if (kind === 'main' && config.activeMainRelPath === relPath) config.activeMainRelPath = '';
    const thumbPath = getThumbAbsPath(relPath);
    if (fs.existsSync(thumbPath)) {
      try { fs.unlinkSync(thumbPath); } catch (_) {}
    }
    saveConfig();
    broadcastState(true);
    return true;
  });

  ipcMain.handle('app:save-thumb', (_evt, { relPath, dataUrl }) => {
    if (!relPath || !dataUrl) return false;
    try {
      ensureMediaDirs();
      const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      fs.writeFileSync(getThumbAbsPath(relPath), Buffer.from(base64, 'base64'));
      broadcastState(true);
      return true;
    } catch (err) {
      console.error('Failed to save thumb:', err);
      return false;
    }
  });

  ipcMain.handle('app:open-media-folder', (_evt, kind) => {
    ensureMediaDirs();
    const dir = kind === 'idle' ? IDLE_MEDIA_DIR : (kind === 'sfx' ? SFX_MEDIA_DIR : MAIN_MEDIA_DIR);
    shell.openPath(dir);
    return true;
  });

  ipcMain.handle('app:update-config', (_evt, partial) => {
    const displayChanged =
      partial.projectorDisplayId !== undefined && partial.projectorDisplayId !== config.projectorDisplayId;
    const fullscreenChanged =
      partial.projectorFullscreen !== undefined && partial.projectorFullscreen !== config.projectorFullscreen;

    config = { ...config, ...partial };
    saveConfig();

    if (displayChanged || fullscreenChanged) {
      positionProjectorWindow();
    }
    broadcastState(true);
    return config;
  });

  ipcMain.handle('arduino:list-ports', async () => {
    try {
      const ports = await SerialPort.list();
      return ports.map((p) => ({
        path: p.path,
        manufacturer: p.manufacturer || '',
        friendlyName: p.friendlyName || p.path,
      }));
    } catch (err) {
      console.error('SerialPort.list error:', err);
      return [];
    }
  });

  ipcMain.handle('arduino:connect', (_evt, portPath) => {
    config.comPort = portPath;
    saveConfig();
    connectArduino(portPath);
    return true;
  });

  ipcMain.handle('arduino:disconnect', () => {
    config.comPort = '';
    saveConfig();
    disconnectArduino(true);
    return true;
  });

  ipcMain.on('control:command', (_evt, cmd) => {
    switch (cmd.action) {
      case 'START_MISSION':
        startMission();
        break;
      case 'PAUSE_RESUME':
        pauseOrResumeMission();
        break;
      case 'WARP_BACK':
        warpBackToIdle();
        break;
      case 'RESET_IDLE':
        resetToIdle();
        break;
      case 'REOPEN_PROJECTOR':
        if (!projectorWindow || projectorWindow.isDestroyed()) {
          createProjectorOnly();
        } else {
          positionProjectorWindow();
          projectorWindow.focus();
        }
        break;
      case 'SIMULATE_FSR':
        handleFsrValue(cmd.value);
        break;
    }
  });

  ipcMain.on('projector:event', (_evt, evt) => {
    if (evt.type === 'MAIN_ENDED') {
      warpBackToIdle();
    } else if (evt.type === 'PROGRESS') {
      runtime.videoProgress = {
        currentTime: evt.currentTime || 0,
        duration: evt.duration || 0,
      };
      broadcastState();
    }
  });
}

function createProjectorOnly() {
  const targetDisplay = getTargetProjectorDisplay();
  projectorWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: 1280,
    height: 720,
    title: 'Space Theater — Projector Output',
    icon: APP_ICON_PATH,
    backgroundColor: '#000000',
    frame: false,
    fullscreen: Boolean(config.projectorFullscreen),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  });
  projectorWindow.loadFile(path.join(__dirname, 'renderer', 'projector.html'));
  projectorWindow.once('ready-to-show', () => {
    positionProjectorWindow();
    projectorWindow.webContents.send('app:state-update', getPublicSnapshot());
  });
  projectorWindow.on('closed', () => {
    projectorWindow = null;
  });
}

// ---------------------------------------------------------------------------
// App Lifecycle
// ---------------------------------------------------------------------------
app.whenReady().then(async () => {
  ensureMediaDirs();
  loadConfig();
  saveConfig();
  registerIpcHandlers();
  createWindows();
  await startRemoteServer();
  await startDevServer();
  startPreviewLoop();

  if (config.comPort) {
    connectArduino(config.comPort);
  }
});

app.on('before-quit', () => {
  disconnectArduino(true);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
