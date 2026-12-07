// Browser Demo Shim for Space Theater (GitHub Pages / Web Preview)
// Does nothing when running inside Electron where preload.js provides window.spaceAPI.
(function () {
  if (window.spaceAPI) return;

  const stateListeners = [];
  const cmdListeners = [];

  const demoConfig = {
    hudEnabled: true,
    fxWarpEnabled: true,
    fxIdleTelemetryEnabled: true,
    fxMalfunctionEnabled: true,
    hudBottomOffset: 48,
    hudOffsetX: 0,
    hudPanelGap: 18,
    hudScale: 100,
    hudText: 'SYSTEM READY — กด Spacebar หรือปุ่ม HOLD TO WARP ค้างไว้เพื่อเริ่มวาร์ป',
    warpInDurationMs: 4200,
    warpOutDurationMs: 3600,
    volume: 0.85,
    muted: false,
    projectionMapping: { rotateDeg: 0, tlX: 0, tlY: 0, trX: 0, trY: 0, blX: 0, blY: 0, brX: 0, brY: 0 },
    cornerMask: {
      top: 0, right: 0, bottom: 0, left: 0,
      tlSize: 0, tlAngle: 0, trSize: 0, trAngle: 0,
      blSize: 0, blAngle: 0, brSize: 0, brAngle: 0,
      consoleHeight: 0, consoleTopWidth: 420, consoleBottomWidth: 680, consoleOffsetX: 0,
    },
  };

  let state = 'IDLE';
  let fsrCharge = 0;
  let fsrRaw = 12;
  let videoProgress = 0;
  let chargeTimer = null;
  let warpTimer = null;
  let mainTimer = null;
  let holding = false;

  function makeSnapshot() {
    return {
      state,
      videoProgress,
      fsrRaw,
      fsrCharge,
      arduino: { connected: true, port: 'WEB-DEMO' },
      media: {
        activeIdleAbsPath: '',
        activeMainAbsPath: '',
        sfx: {},
      },
      config: demoConfig,
    };
  }

  function emitState() {
    const snap = makeSnapshot();
    stateListeners.forEach((cb) => {
      try { cb(snap); } catch (_) {}
    });
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'SPACE_THEATER_STATE', state, fsrCharge, videoProgress }, '*');
    }
  }

  function emitCmd(cmd) {
    cmdListeners.forEach((cb) => {
      try { cb(cmd); } catch (_) {}
    });
  }

  function clearAllTimers() {
    if (chargeTimer) { clearInterval(chargeTimer); chargeTimer = null; }
    if (warpTimer) { clearTimeout(warpTimer); warpTimer = null; }
    if (mainTimer) { clearInterval(mainTimer); mainTimer = null; }
  }

  function startWarpIn() {
    clearAllTimers();
    state = 'WARPING_IN';
    fsrCharge = 1;
    emitState();
    warpTimer = setTimeout(() => {
      state = 'PLAYING_MAIN';
      fsrCharge = 0;
      videoProgress = 0;
      emitState();
      // Simulate 12s main mission in web demo
      const startTs = Date.now();
      const duration = 12000;
      mainTimer = setInterval(() => {
        const elapsed = Date.now() - startTs;
        videoProgress = Math.min(1, elapsed / duration);
        emitState();
        if (videoProgress >= 1) {
          startWarpOut();
        }
      }, 150);
    }, demoConfig.warpInDurationMs);
  }

  function startWarpOut() {
    clearAllTimers();
    state = 'WARPING_OUT';
    fsrCharge = 0;
    emitState();
    warpTimer = setTimeout(() => {
      state = 'IDLE';
      videoProgress = 0;
      fsrRaw = 12;
      emitState();
    }, demoConfig.warpOutDurationMs);
  }

  function startHold() {
    if (holding) return;
    holding = true;
    if (state === 'PLAYING_MAIN') {
      // Mid-mission press returns to Earth
      startWarpOut();
      return;
    }
    if (state !== 'IDLE') return;

    state = 'CHARGING';
    fsrCharge = 0.02;
    fsrRaw = 640;
    emitState();

    const stepMs = 40;
    const totalMs = 1500;
    chargeTimer = setInterval(() => {
      fsrCharge = Math.min(1, fsrCharge + stepMs / totalMs);
      fsrRaw = Math.round(640 + fsrCharge * 320);
      emitState();
      if (fsrCharge >= 1) {
        clearInterval(chargeTimer);
        chargeTimer = null;
        startWarpIn();
      }
    }, stepMs);
  }

  function endHold() {
    if (!holding) return;
    holding = false;
    if (state === 'CHARGING') {
      clearInterval(chargeTimer);
      chargeTimer = null;
      const pct = fsrCharge;
      fsrCharge = 0;
      fsrRaw = 12;
      state = 'IDLE';
      emitState();
      if (pct >= 0.08 && pct < 1) {
        emitCmd({ type: 'CHARGE_ABORTED' });
      }
    }
  }

  window.spaceAPI = {
    getSnapshot: () => Promise.resolve(makeSnapshot()),
    onStateUpdate: (cb) => { stateListeners.push(cb); },
    onProjectorCommand: (cb) => { cmdListeners.push(cb); },
    sendProjectorEvent: (type) => {
      if (type === 'MAIN_ENDED' && state === 'PLAYING_MAIN') startWarpOut();
    },
    sendControlCommand: (cmd) => {
      if (cmd === 'START_MISSION') startWarpIn();
      if (cmd === 'RESET_IDLE') {
        clearAllTimers();
        state = 'IDLE';
        fsrCharge = 0;
        videoProgress = 0;
        fsrRaw = 12;
        emitState();
      }
    },
  };

  // Enhance web demo visuals once DOM is ready
  window.addEventListener('DOMContentLoaded', () => {
    const fallback = document.getElementById('no-video-fallback');
    if (fallback) {
      const sub = fallback.querySelector('.fallback-sub');
      if (sub) {
        sub.textContent = 'WEB DEMO MODE — กด Spacebar ค้างไว้เพื่อชาร์จวาร์ป (ปล่อยก่อน 100% เพื่อทดสอบระบบขัดข้อง)';
      }
      // Add subtle ambient starfield canvas inside fallback
      const bgCanvas = document.createElement('canvas');
      bgCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;opacity:0.75;';
      fallback.prepend(bgCanvas);
      const bctx = bgCanvas.getContext('2d');
      const stars = Array.from({ length: 140 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: Math.random() * 1.6 + 0.4,
        s: Math.random() * 0.00018 + 0.00005,
        a: Math.random() * 0.7 + 0.3,
      }));
      function resizeBg() {
        bgCanvas.width = window.innerWidth;
        bgCanvas.height = window.innerHeight;
      }
      resizeBg();
      window.addEventListener('resize', resizeBg);
      function tickStars() {
        bctx.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
        for (const st of stars) {
          st.y = (st.y + st.s) % 1;
          bctx.fillStyle = `rgba(180, 230, 255, ${st.a})`;
          bctx.beginPath();
          bctx.arc(st.x * bgCanvas.width, st.y * bgCanvas.height, st.r, 0, Math.PI * 2);
          bctx.fill();
        }
        requestAnimationFrame(tickStars);
      }
      tickStars();
    }
  });

  // Keyboard Spacebar support for standalone browser testing
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      startHold();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      endHold();
    }
  });

  // Parent iframe control messages
  window.addEventListener('message', (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'DEMO_HOLD_START') startHold();
    if (msg.type === 'DEMO_HOLD_END') endHold();
    if (msg.type === 'DEMO_WARP_NOW') startWarpIn();
    if (msg.type === 'DEMO_RETURN') startWarpOut();
    if (msg.type === 'DEMO_RESET') window.spaceAPI.sendControlCommand('RESET_IDLE');
    if (msg.type === 'DEMO_TOGGLE_HUD') {
      demoConfig.hudEnabled = !demoConfig.hudEnabled;
      emitState();
    }
    if (msg.type === 'DEMO_TOGGLE_TELEMETRY') {
      demoConfig.fxIdleTelemetryEnabled = !demoConfig.fxIdleTelemetryEnabled;
      emitState();
    }
  });
})();
