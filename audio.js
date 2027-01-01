'use strict';

(function (root) {
  let ctx = null;
  let muted = false;
  let bgmTimer = 0;
  let bgmStep = 0;
  // Warm 90s lo-fi 8-bit sunset stroll (triangle melody + soft sine bass)
  const BGM_LEAD = [523, 0, 659, 0, 587, 523, 440, 0, 494, 0, 587, 0, 523, 0, 392, 0];
  const BGM_BASS = [262, 0, 262, 0, 220, 0, 220, 0, 196, 0, 196, 0, 262, 0, 196, 0];

  function ensureContext() {
    if (muted) return null;
    if (!ctx && typeof AudioContext !== 'undefined') {
      try { ctx = new AudioContext(); } catch { return null; }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function startBgm() {
    if (muted || bgmTimer || typeof setInterval !== 'function') return;
    bgmTimer = setInterval(() => {
      if (muted || (typeof document !== 'undefined' && document.hidden)) return;
      const ac = ensureContext();
      if (!ac) return;
      const idx = bgmStep % BGM_LEAD.length;
      if (BGM_LEAD[idx]) tone(BGM_LEAD[idx], 0.22, 'triangle', 0.022);
      if (BGM_BASS[idx]) tone(BGM_BASS[idx], 0.24, 'sine', 0.026);
      bgmStep = (bgmStep + 1) % BGM_LEAD.length;
    }, 260);
  }
  function stopBgm() {
    if (bgmTimer) clearInterval(bgmTimer);
    bgmTimer = 0;
  }

  function tone(freq, dur, type = 'triangle', gainVal = 0.08, endFreq = null, delay = 0) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  const api = {
    setMuted(val) { muted = Boolean(val); if (muted) stopBgm(); },
    unlock() { ensureContext(); startBgm(); },
    shutter() {
      // Crisp mechanical leaf shutter click + film advance ratchet
      tone(1200, 0.03, 'square', 0.09, 240, 0);
      tone(180, 0.04, 'sawtooth', 0.07, 90, 0.03);
      tone(420, 0.035, 'triangle', 0.05, 520, 0.14);
      tone(460, 0.035, 'triangle', 0.05, 560, 0.21);
    },
    mission() {
      tone(587, 0.07, 'triangle', 0.07, null, 0.06);
      tone(880, 0.12, 'triangle', 0.08, null, 0.14);
    },
    developed() {
      tone(523, 0.09, 'triangle', 0.07, null, 0);
      tone(659, 0.09, 'triangle', 0.07, null, 0.09);
      tone(784, 0.16, 'triangle', 0.08, null, 0.18);
    },
    release() {
      stopBgm();
      if (!ctx) return;
      try {
        if (typeof ctx.close === 'function') ctx.close().catch(() => {});
        else if (typeof ctx.suspend === 'function') ctx.suspend().catch(() => {});
      } catch {}
      ctx = null;
    }
  };

  if (typeof root.addEventListener === 'function') {
    root.addEventListener('pagehide', () => api.release());
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SixFramesAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
