'use strict';

(function () {
  const E = window.SixFramesEngine;
  const A = window.SixFramesAudio;
  if (!E || !A) return;

  const STORAGE_THEME = 'six-frames:theme';
  const STORAGE_MUTE = 'six-frames:mute';
  const STORAGE_BEST = 'six-frames:best';
  const STORAGE_LANG = 'six-frames:lang';
  const THEMES = ['film', 'geo', 'lcd'];
  const THEME_LABELS = { film: 'FILM', geo: 'GEO', lcd: 'LCD' };

  const $ = (id) => document.getElementById(id);
  const canvas = $('street');
  const ctx = canvas.getContext('2d');
  const sheetCanvas = $('contactSheet');
  const sheetCtx = sheetCanvas.getContext('2d');
  const DIALOG = document.querySelector('dialog');
  const LANG_SEL = $('language');

  const els = {
    themeToggle: $('themeToggle'),
    muteBtn: $('muteBtn'),
    iconSoundOn: $('iconSoundOn'),
    iconSoundOff: $('iconSoundOff'),
    help: $('help'),
    mFramesVal: $('mFramesVal'),
    mScoreVal: $('mScoreVal'),
    mMissionVal: $('mMissionVal'),
    framesVal: $('framesVal'),
    scoreVal: $('scoreVal'),
    bestVal: $('bestVal'),
    missionCountVal: $('missionCountVal'),
    missionList: $('missionList'),
    mobileMissions: $('mobileMissions'),
    shutterBtn: $('shutterBtn'),
    resetRollBtn: $('resetRollBtn'),
    share: $('share'),
    darkroomOverlay: $('darkroomOverlay'),
    finalScoreVal: $('finalScoreVal'),
    newRollBtn: $('newRollBtn'),
    saveStripBtn: $('saveStripBtn'),
    overlayShareBtn: $('overlayShareBtn'),
    toast: $('toast')
  };

  let activeLang = 'en';
  let theme = 'film';
  let muted = false;
  let bestScore = 0;
  let rollCounter = 1;
  let state = null;
  let capturedFrames = []; // offscreen canvases
  let rafId = 0;
  let lastTs = 0;
  let acc = 0;
  let toastTimer = 0;

  function readStorage(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : v; } catch { return fallback; }
  }
  function writeStorage(key, val) {
    try { localStorage.setItem(key, val); } catch { /* ignore */ }
  }

  function t(key, fallback) {
    const dict = (typeof messages !== 'undefined' && (messages[activeLang] || messages.en)) || {};
    return dict[key] || fallback || key;
  }

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    try { els.toast.showPopover(); } catch { els.toast.hidden = false; }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      try { els.toast.hidePopover(); } catch { els.toast.hidden = true; }
    }, 2200);
  }

  function subjectLabel(id) {
    return t(`sub_${id}`, id);
  }

  function applyLanguage(code) {
    const chosen = (typeof messages !== 'undefined' && messages[code])
      ? code
      : (typeof detectLanguage === 'function' ? detectLanguage(navigator.languages, navigator.language) : 'en');
    activeLang = chosen;
    document.documentElement.lang = chosen;
    document.documentElement.dir = chosen === 'ar' ? 'rtl' : 'ltr';
    const dict = (typeof messages !== 'undefined' && (messages[chosen] || messages.en)) || {};
    document.querySelectorAll('[data-text]').forEach((el) => {
      const key = el.getAttribute('data-text');
      if (dict[key]) el.textContent = dict[key];
    });
    if (dict.appTitle) document.title = dict.appTitle;
    if (LANG_SEL && LANG_SEL.options[0] && dict.auto) LANG_SEL.options[0].textContent = dict.auto;
    const fb = $('feedback');
    if (fb) fb.href = `https://peterkuo.github.io/webApps/feedback/?app=six-frames&lang=${encodeURIComponent(chosen)}`;
    if (state) syncUI();
  }

  function initLanguageAndDialog() {
    const verEl = $('version');
    if (verEl && typeof RELEASE !== 'undefined') verEl.textContent = RELEASE;
    const actVer = $('activeVersion');
    if (actVer && typeof RELEASE !== 'undefined') actVer.textContent = RELEASE;

    if (LANG_SEL && typeof messages !== 'undefined') {
      LANG_SEL.textContent = '';
      const autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = messages.en.auto || 'Automatic';
      LANG_SEL.appendChild(autoOpt);
      for (const [code, obj] of Object.entries(messages)) {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = obj.name || code;
        LANG_SEL.appendChild(opt);
      }
      const urlLang = new URLSearchParams(location.search).get('lang');
      const saved = readStorage(STORAGE_LANG, 'auto');
      const initial = (urlLang && messages[urlLang]) ? urlLang : saved;
      LANG_SEL.value = (initial === 'auto' || messages[initial]) ? initial : 'auto';
      applyLanguage(LANG_SEL.value === 'auto' ? '' : LANG_SEL.value);
      LANG_SEL.addEventListener('change', () => {
        writeStorage(STORAGE_LANG, LANG_SEL.value);
        applyLanguage(LANG_SEL.value === 'auto' ? '' : LANG_SEL.value);
      });
    } else {
      applyLanguage('en');
    }

    if (els.help && DIALOG) {
      els.help.addEventListener('click', () => { if (!DIALOG.open) DIALOG.showModal(); });
      DIALOG.addEventListener('click', (e) => { if (e.target === DIALOG) DIALOG.close(); });
    }
  }

  function applyTheme(next) {
    theme = THEMES.includes(next) ? next : 'film';
    document.body.dataset.theme = theme;
    els.themeToggle.textContent = THEME_LABELS[theme];
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'film' ? '#1a1714' : (theme === 'geo' ? '#f5f2eb' : '#c9d4b5');
    writeStorage(STORAGE_THEME, theme);
    draw();
  }

  function applyMute(next) {
    muted = Boolean(next);
    A.setMuted(muted);
    els.muteBtn.setAttribute('aria-pressed', String(muted));
    els.iconSoundOn.hidden = muted;
    els.iconSoundOff.hidden = !muted;
    writeStorage(STORAGE_MUTE, muted ? '1' : '0');
  }

  function startRoll(customSeed) {
    const params = new URLSearchParams(location.search);
    const seed = customSeed || params.get('seed') || `${E.todaySeed()}-${rollCounter}`;
    state = E.createInitialState({ seed });
    capturedFrames = [];
    els.darkroomOverlay.hidden = true;
    syncUI();
    draw();
  }

  function syncUI() {
    if (!state) return;
    const fStr = String(state.framesLeft).padStart(2, '0');
    const doneCount = state.missions.filter((m) => m.done).length;
    els.mFramesVal.textContent = fStr;
    els.framesVal.textContent = fStr;
    els.mScoreVal.textContent = String(state.score);
    els.scoreVal.textContent = String(state.score);
    els.bestVal.textContent = String(bestScore);
    els.mMissionVal.textContent = `${doneCount}/3`;
    els.missionCountVal.textContent = `${doneCount}/3`;

    els.shutterBtn.disabled = state.status !== 'shooting' || state.windCooldown > 0;

    // Desktop mission list
    els.missionList.textContent = '';
    els.mobileMissions.textContent = '';
    for (const m of state.missions) {
      const li = document.createElement('li');
      if (m.done) li.className = 'done';
      const span = document.createElement('span');
      span.textContent = subjectLabel(m.id);
      const mark = document.createElement('span');
      mark.textContent = m.done ? '✓' : '○';
      li.append(span, mark);
      els.missionList.appendChild(li);

      const chip = document.createElement('span');
      chip.className = m.done ? 'm-chip done' : 'm-chip';
      chip.textContent = `${m.done ? '✓ ' : ''}${subjectLabel(m.id)}`;
      els.mobileMissions.appendChild(chip);
    }

    if (state.status === 'developed') {
      els.finalScoreVal.textContent = String(state.score);
      renderContactSheet();
      els.darkroomOverlay.hidden = false;
    }
  }

  function palette() {
    if (theme === 'geo') {
      return {
        sky1: '#f59e0b', sky2: '#fde68a', sun: '#fffbeb', bld: '#475569', bld2: '#334155',
        bridge: '#1e293b', road: '#64748b', train: '#dc2626', cat: '#ea580c', plane: '#ffffff',
        cyclist: '#2563eb', bird: '#0f172a', lanternOff: '#94a3b8', lanternOn: '#f97316',
        vf: '#ffffff', text: '#fef08a'
      };
    }
    if (theme === 'lcd') {
      return {
        sky1: '#c9d4b5', sky2: '#bcc9a6', sun: '#d9e3c6', bld: '#4b5c43', bld2: '#3a4a34',
        bridge: '#2d3d28', road: '#3a4a34', train: '#1a2618', cat: '#1a2618', plane: '#1a2618',
        cyclist: '#1a2618', bird: '#1a2618', lanternOff: '#5e7054', lanternOn: '#1a2618',
        vf: '#1a2618', text: '#1a2618'
      };
    }
    return {
      sky1: '#431407', sky2: '#c2410c', sun: '#fde047', bld: '#1c1917', bld2: '#292524',
      bridge: '#0c0a09', road: '#27272a', train: '#ef4444', cat: '#fb923c', plane: '#fef3c7',
      cyclist: '#38bdf8', bird: '#fef08a', lanternOff: '#57534e', lanternOn: '#facc15',
      vf: '#fef08a', text: '#f97316'
    };
  }

  function drawScene(c) {
    const P = palette();
    // Sunset gradient
    const g = c.createLinearGradient(0, 0, 0, E.H);
    g.addColorStop(0, P.sky1);
    g.addColorStop(0.65, P.sky2);
    g.addColorStop(1, P.bld);
    c.fillStyle = g;
    c.fillRect(0, 0, E.W, E.H);

    // Setting sun
    c.fillStyle = P.sun;
    c.beginPath();
    c.arc(92, 86, 26, 0, Math.PI * 2);
    c.fill();

    // Distant skyline
    c.fillStyle = P.bld2;
    const blds = [[0, 140, 68], [68, 118, 56], [124, 152, 64], [188, 128, 72], [260, 146, 62], [322, 112, 82], [404, 134, 76]];
    for (const [bx, by, bw] of blds) {
      c.fillRect(bx, by, bw - 2, E.H - by);
    }

    // Overpass bridge
    c.fillStyle = P.bridge;
    c.fillRect(0, 124, E.W, 10);
    for (let px = 40; px < E.W; px += 96) c.fillRect(px, 134, 12, 126);

    // Power lines
    c.strokeStyle = P.bridge;
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, 74); c.quadraticCurveTo(E.W / 2, 92, E.W, 70);
    c.moveTo(0, 84); c.quadraticCurveTo(E.W / 2, 102, E.W, 80);
    c.stroke();

    // Street road
    c.fillStyle = P.road;
    c.fillRect(0, 240, E.W, 60);
    c.fillStyle = P.sun;
    for (let dx = 12; dx < E.W; dx += 44) c.fillRect(dx, 268, 22, 3);

    // Noodle shop awning
    c.fillStyle = P.bld;
    c.fillRect(326, 166, 90, 74);
    c.fillStyle = P.train;
    c.fillRect(322, 164, 98, 12);

    // Actors
    for (const a of state.actors) {
      if (a.id === 'train') {
        c.fillStyle = P.train;
        c.fillRect(a.x - 54, a.y - 10, 108, 22);
        c.fillStyle = P.sun;
        for (let wx = -44; wx <= 36; wx += 18) c.fillRect(a.x + wx, a.y - 5, 11, 8);
      } else if (a.id === 'cat') {
        c.fillStyle = P.cat;
        c.fillRect(a.x - 10, a.y - 6, 18, 12);
        c.fillRect(a.x + 4, a.y - 12, 9, 9);
        // Ears
        c.fillRect(a.x + 4, a.y - 15, 3, 3);
        c.fillRect(a.x + 10, a.y - 15, 3, 3);
        // Tail
        c.fillRect(a.x - 14, a.y - 12, 4, 8);
      } else if (a.id === 'plane') {
        c.fillStyle = P.plane;
        c.beginPath();
        c.moveTo(a.x - 12, a.y);
        c.lineTo(a.x + 12, a.y - 6);
        c.lineTo(a.x + 6, a.y + 6);
        c.closePath();
        c.fill();
      } else if (a.id === 'cyclist') {
        c.strokeStyle = P.cyclist;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(a.x - 9, a.y + 6, 6, 0, Math.PI * 2);
        c.arc(a.x + 9, a.y + 6, 6, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = P.cyclist;
        c.fillRect(a.x - 4, a.y - 10, 8, 12);
        c.beginPath();
        c.arc(a.x, a.y - 14, 4, 0, Math.PI * 2);
        c.fill();
      } else if (a.id === 'bird') {
        c.strokeStyle = P.bird;
        c.lineWidth = 2;
        const flap = Math.sin(a.phase * 2.5) * 5;
        c.beginPath();
        c.moveTo(a.x - 9, a.y - flap);
        c.lineTo(a.x, a.y);
        c.lineTo(a.x + 9, a.y - flap);
        c.stroke();
      } else if (a.id === 'lantern') {
        c.fillStyle = a.lit ? P.lanternOn : P.lanternOff;
        c.beginPath();
        c.ellipse(a.x, a.y, 9, 13, 0, 0, Math.PI * 2);
        c.fill();
        if (a.lit) {
          c.strokeStyle = P.sun;
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(a.x, a.y, 17, 0, Math.PI * 2);
          c.stroke();
        }
      }
    }
  }

  function captureViewfinderSnapshot(shot) {
    const off = document.createElement('canvas');
    off.width = E.VF_W;
    off.height = E.VF_H;
    const oc = off.getContext('2d');
    oc.save();
    oc.translate(-(shot.x - E.VF_W / 2), -(shot.y - E.VF_H / 2));
    drawScene(oc);
    oc.restore();
    // 90s quartz date stamp
    oc.fillStyle = '#fb923c';
    oc.font = 'bold 10px ui-monospace, Consolas, monospace';
    oc.textAlign = 'right';
    oc.fillText(`'97 08 15 #${shot.frameNo}`, E.VF_W - 6, E.VF_H - 6);
    capturedFrames.push({ canvas: off, shot });
  }

  function renderContactSheet() {
    const cw = sheetCanvas.width;
    const ch = sheetCanvas.height;
    sheetCtx.fillStyle = '#12100e';
    sheetCtx.fillRect(0, 0, cw, ch);

    // Sprocket holes top & bottom
    sheetCtx.fillStyle = '#292524';
    for (let sx = 10; sx < cw - 10; sx += 22) {
      sheetCtx.fillRect(sx, 5, 10, 6);
      sheetCtx.fillRect(sx, ch - 11, 10, 6);
    }

    const cellW = 126;
    const cellH = 80;
    for (let i = 0; i < 6; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 14 + col * (cellW + 7);
      const y = 16 + row * (cellH + 8);
      sheetCtx.fillStyle = '#1c1917';
      sheetCtx.fillRect(x, y, cellW, cellH);
      const item = capturedFrames[i];
      if (item) {
        sheetCtx.drawImage(item.canvas, x, y, cellW, cellH);
        sheetCtx.fillStyle = 'rgba(0,0,0,0.6)';
        sheetCtx.fillRect(x + 3, y + 3, 42, 14);
        sheetCtx.fillStyle = item.shot.missionHit ? '#4ade80' : '#fef08a';
        sheetCtx.font = 'bold 9px ui-monospace, Consolas, monospace';
        sheetCtx.fillText(`+${item.shot.score}`, x + 6, y + 13);
      }
    }
  }

  function draw() {
    if (!state) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rw = E.W * dpr;
    const rh = E.H * dpr;
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw;
      canvas.height = rh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(ctx);

    const P = palette();
    const x0 = state.vfX - E.VF_W / 2;
    const y0 = state.vfY - E.VF_H / 2;

    // Subtle outer vignette outside viewfinder
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fillRect(0, 0, E.W, y0);
    ctx.fillRect(0, y0 + E.VF_H, E.W, E.H - (y0 + E.VF_H));
    ctx.fillRect(0, y0, x0, E.VF_H);
    ctx.fillRect(x0 + E.VF_W, y0, E.W - (x0 + E.VF_W), E.VF_H);

    // Viewfinder corner brackets
    ctx.strokeStyle = P.vf;
    ctx.lineWidth = 2;
    const b = 14;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + b); ctx.lineTo(x0, y0); ctx.lineTo(x0 + b, y0);
    ctx.moveTo(x0 + E.VF_W - b, y0); ctx.lineTo(x0 + E.VF_W, y0); ctx.lineTo(x0 + E.VF_W, y0 + b);
    ctx.moveTo(x0, y0 + E.VF_H - b); ctx.lineTo(x0, y0 + E.VF_H); ctx.lineTo(x0 + b, y0 + E.VF_H);
    ctx.moveTo(x0 + E.VF_W - b, y0 + E.VF_H); ctx.lineTo(x0 + E.VF_W, y0 + E.VF_H); ctx.lineTo(x0 + E.VF_W, y0 + E.VF_H - b);
    ctx.stroke();

    // Center focus cross
    ctx.beginPath();
    ctx.moveTo(state.vfX - 6, state.vfY); ctx.lineTo(state.vfX + 6, state.vfY);
    ctx.moveTo(state.vfX, state.vfY - 6); ctx.lineTo(state.vfX, state.vfY + 6);
    ctx.stroke();

    // Quartz frame counter
    ctx.fillStyle = P.text;
    ctx.font = 'bold 11px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`EXP ${String(state.framesLeft).padStart(2, '0')}/06`, x0 + 6, y0 + E.VF_H - 6);

    // Shutter flash
    if (state.flashLife > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, state.flashLife / 0.24)})`;
      ctx.fillRect(0, 0, E.W, E.H);
    }
  }

  function triggerSnap() {
    A.unlock();
    const shot = E.snap(state);
    if (!shot) return;
    captureViewfinderSnapshot(shot);
    A.shutter();
    if (shot.missionHit) {
      A.mission();
      showToast(`${subjectLabel(shot.missionHit)} +${shot.score}`);
    } else {
      showToast(`#${shot.frameNo} +${shot.score}`);
    }
    if (state.status === 'developed') {
      A.developed();
      if (state.score > bestScore) {
        bestScore = state.score;
        writeStorage(STORAGE_BEST, String(bestScore));
      }
    }
    syncUI();
    draw();
  }

  function tick(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    acc += dt;
    while (acc >= E.FIXED_DT) {
      E.stepFixed(state, E.FIXED_DT);
      acc -= E.FIXED_DT;
    }
    els.shutterBtn.disabled = state.status !== 'shooting' || state.windCooldown > 0;
    draw();
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId) return;
    lastTs = 0;
    rafId = requestAnimationFrame(tick);
  }
  function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function moveFromPointer(e) {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * E.W;
    const y = ((e.clientY - rect.top) / rect.height) * E.H;
    E.moveViewfinder(state, x, y);
  }

  let pointerActive = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (state.status !== 'shooting') return;
    A.unlock();
    pointerActive = true;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    moveFromPointer(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (state.status !== 'shooting') return;
    if (pointerActive || e.pointerType === 'mouse') moveFromPointer(e);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (pointerActive && e.pointerType === 'mouse') triggerSnap();
    pointerActive = false;
  });
  canvas.addEventListener('pointercancel', () => { pointerActive = false; });

  els.shutterBtn.addEventListener('click', triggerSnap);
  const nextRoll = () => {
    rollCounter += 1;
    startRoll(`${E.todaySeed()}-${rollCounter}`);
  };
  els.resetRollBtn.addEventListener('click', nextRoll);
  els.newRollBtn.addEventListener('click', nextRoll);

  els.saveStripBtn.addEventListener('click', () => {
    try {
      const a = document.createElement('a');
      a.download = `six-frames-${state.seed}.png`;
      a.href = sheetCanvas.toDataURL('image/png');
      a.click();
    } catch {
      showToast(t('shareFailed', 'Unable to save image.'));
    }
  });

  els.themeToggle.addEventListener('click', () => {
    const idx = (THEMES.indexOf(theme) + 1) % THEMES.length;
    applyTheme(THEMES[idx]);
  });
  els.muteBtn.addEventListener('click', () => applyMute(!muted));

  async function doShare() {
    const url = new URL(location.href);
    url.searchParams.set('seed', state.seed);
    const doneCount = state.missions.filter((m) => m.done).length;
    const text = `${t('appTitle', 'Six Frames')} · ${state.score} pts · ${doneCount}/3\n${url.href}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: t('appTitle', 'Six Frames'), text, url: url.href });
        return;
      }
    } catch { /* fallback */ }
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('shareCopied', 'Link copied.'));
      return;
    } catch { /* execCommand fallback */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      showToast(ok ? t('shareCopied', 'Link copied.') : t('shareFailed', 'Unable to share or copy the link.'));
    } catch {
      showToast(t('shareFailed', 'Unable to share or copy the link.'));
    }
  }
  els.share.addEventListener('click', doShare);
  els.overlayShareBtn.addEventListener('click', doShare);

  window.addEventListener('keydown', (e) => {
    if (DIALOG && DIALOG.open) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); E.moveViewfinder(state, state.vfX - 18, state.vfY); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); E.moveViewfinder(state, state.vfX + 18, state.vfY); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); E.moveViewfinder(state, state.vfX, state.vfY - 18); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); E.moveViewfinder(state, state.vfX, state.vfY + 18); }
    else if (e.key === ' ' || e.key === 'Enter') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault();
      triggerSnap();
    } else if (e.key === 'r' || e.key === 'R') {
      nextRoll();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });
  window.addEventListener('pagehide', stopLoop);

  bestScore = Number(readStorage(STORAGE_BEST, '0')) || 0;
  initLanguageAndDialog();
  applyTheme(readStorage(STORAGE_THEME, 'film'));
  applyMute(readStorage(STORAGE_MUTE, '0') === '1');
  startRoll();
  startLoop();
})();

;(function () {
  const fsBtn = document.getElementById('fullscreenBtn');
  const fsExitBtn = document.getElementById('fsExitBtn');
  const fsTarget = document.querySelector('.play-col, .stage-col, main');
  if (!fsBtn || !fsTarget) return;
  if (!document.fullscreenEnabled) {
    fsBtn.hidden = true;
    return;
  }
  function toggleFs() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(function () {});
    } else {
      fsTarget.requestFullscreen().catch(function () {});
    }
  }
  function syncFs() {
    const isFs = !!document.fullscreenElement;
    if (fsExitBtn) fsExitBtn.hidden = !isFs;
  }
  fsBtn.addEventListener('click', toggleFs);
  if (fsExitBtn) fsExitBtn.addEventListener('click', toggleFs);
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.key && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      toggleFs();
    }
  });
})();

/* Retro Encyclopedia Fullscreen Max-Fill Fit v2 */
;(function () {
  function fitFsCanvas() {
    const fsEl = document.fullscreenElement;
    const all = document.querySelectorAll('canvas:not(#contactSheet)');
    if (!fsEl) {
      all.forEach(function (cv) {
        cv.style.removeProperty('width');
        cv.style.removeProperty('height');
      });
      return;
    }
    const cv = fsEl.querySelector('canvas:not(#contactSheet)');
    if (!cv) return;
    const wrap = cv.parentElement || fsEl;
    const availW = Math.max(100, wrap.clientWidth);
    const availH = Math.max(100, wrap.clientHeight);
    const cw = cv.width || 480;
    const ch = cv.height || 320;
    const scale = Math.min(availW / cw, availH / ch);
    cv.style.setProperty('width', Math.floor(cw * scale) + 'px', 'important');
    cv.style.setProperty('height', Math.floor(ch * scale) + 'px', 'important');
  }
  function scheduleFit() {
    fitFsCanvas();
    requestAnimationFrame(fitFsCanvas);
    setTimeout(fitFsCanvas, 120);
  }
  document.addEventListener('fullscreenchange', scheduleFit);
  window.addEventListener('resize', function () {
    if (document.fullscreenElement) fitFsCanvas();
  });
})();
