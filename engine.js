'use strict';

(function (root) {
  const FIXED_DT = 1 / 60;
  const W = 480;
  const H = 300;
  const MAX_FRAMES = 6;
  const VF_W = 148;
  const VF_H = 104;

  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str ?? 'six-frames');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1;
  }

  function createRng(seedValue) {
    let a = typeof seedValue === 'number' ? (seedValue >>> 0) || 1 : hashSeed(seedValue);
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function todaySeed(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const SUBJECT_TYPES = ['train', 'cat', 'plane', 'cyclist', 'bird', 'lantern'];

  function createActors(rng) {
    return [
      { id: 'train', x: -120 - rng() * 160, y: 112, vx: 68, vy: 0, w: 112, h: 24, active: true, phase: rng() * 6 },
      { id: 'cat', x: 110 + rng() * 80, y: 246, vx: 22, vy: 0, w: 26, h: 20, active: true, phase: rng() * 6, jumping: false },
      { id: 'plane', x: W + 40 + rng() * 120, y: 58 + rng() * 44, vx: -58, vy: 0, w: 24, h: 14, active: true, phase: rng() * 6 },
      { id: 'cyclist', x: -40 - rng() * 140, y: 256, vx: 52, vy: 0, w: 32, h: 26, active: true, phase: rng() * 6 },
      { id: 'bird', x: 40 + rng() * 380, y: 72 + rng() * 55, vx: 38 * (rng() > 0.5 ? 1 : -1), vy: 0, w: 20, h: 14, active: true, phase: rng() * 6 },
      { id: 'lantern', x: 356, y: 182, vx: 0, vy: 0, w: 24, h: 32, active: true, phase: rng() * 6, lit: false }
    ];
  }

  function pickMissions(rng) {
    const pool = [...SUBJECT_TYPES];
    const picked = [];
    for (let i = 0; i < 3; i++) {
      const idx = Math.floor(rng() * pool.length);
      picked.push({ id: pool.splice(idx, 1)[0], done: false });
    }
    return picked;
  }

  function createInitialState(options = {}) {
    const seed = options.seed ? String(options.seed) : todaySeed();
    const rng = createRng(seed);
    return {
      status: 'shooting', // 'shooting' | 'developed'
      seed,
      time: 0,
      framesLeft: MAX_FRAMES,
      score: 0,
      vfX: W / 2,
      vfY: H / 2,
      flashLife: 0,
      windCooldown: 0,
      actors: createActors(rng),
      missions: pickMissions(rng),
      shots: [], // { frameNo, score, subjects, missionHit, x, y }
      events: [],
      _rng: rng
    };
  }

  function moveViewfinder(state, x, y) {
    state.vfX = Math.max(VF_W / 2, Math.min(W - VF_W / 2, x));
    state.vfY = Math.max(VF_H / 2, Math.min(H - VF_H / 2, y));
  }

  function stepFixed(state, dt = FIXED_DT) {
    state.events = [];
    state.time += dt;
    if (state.flashLife > 0) state.flashLife = Math.max(0, state.flashLife - dt);
    if (state.windCooldown > 0) state.windCooldown = Math.max(0, state.windCooldown - dt);

    for (const a of state.actors) {
      a.phase += dt * 3;
      if (a.id === 'train') {
        a.x += a.vx * dt;
        if (a.x > W + 160) a.x = -220 - state._rng() * 140;
      } else if (a.id === 'cat') {
        a.x += a.vx * dt;
        if (a.x < 70 || a.x > 290) a.vx *= -1;
        // Periodic hop onto scooter/wall
        const hop = Math.sin(state.time * 1.4 + a.phase * 0.15);
        a.jumping = hop > 0.72;
        a.y = a.jumping ? 220 - (hop - 0.72) * 55 : 246;
      } else if (a.id === 'plane') {
        a.x += a.vx * dt;
        a.y += Math.sin(a.phase * 0.7) * 14 * dt;
        if (a.x < -60) {
          a.x = W + 60 + state._rng() * 120;
          a.y = 48 + state._rng() * 64;
        }
      } else if (a.id === 'cyclist') {
        a.x += a.vx * dt;
        if (a.x > W + 90) a.x = -90 - state._rng() * 120;
      } else if (a.id === 'bird') {
        a.x += a.vx * dt;
        a.y += Math.cos(a.phase) * 18 * dt;
        if (a.x < -30) a.x = W + 30;
        if (a.x > W + 30) a.x = -30;
      } else if (a.id === 'lantern') {
        // Neon noodle lantern pulses brightly in golden windows
        a.lit = Math.sin(state.time * 1.8) > 0.15;
      }
    }
    return state;
  }

  function snap(state) {
    if (state.status !== 'shooting' || state.framesLeft <= 0 || state.windCooldown > 0) return null;

    const left = state.vfX - VF_W / 2;
    const right = state.vfX + VF_W / 2;
    const top = state.vfY - VF_H / 2;
    const bottom = state.vfY + VF_H / 2;

    const caught = [];
    let frameScore = 10; // base composition
    let missionHit = null;

    for (const a of state.actors) {
      if (a.x >= left + 8 && a.x <= right - 8 && a.y >= top + 8 && a.y <= bottom - 8) {
        if (a.id === 'lantern' && !a.lit) continue; // only scores when glowing
        caught.push(a.id);
        const dist = Math.hypot(a.x - state.vfX, a.y - state.vfY);
        const centerBonus = Math.round(Math.max(15, 65 - dist * 0.65));
        const actionBonus = (a.id === 'cat' && a.jumping) ? 35 : (a.id === 'train' ? 25 : 15);
        frameScore += centerBonus + actionBonus;
      }
    }

    for (const m of state.missions) {
      if (!m.done && caught.includes(m.id)) {
        m.done = true;
        missionHit = m.id;
        frameScore += 120;
      }
    }

    // Bonus for multi-subject storytelling frame
    if (caught.length >= 2) frameScore += 45;

    const shot = {
      frameNo: MAX_FRAMES - state.framesLeft + 1,
      score: frameScore,
      subjects: caught,
      missionHit,
      x: state.vfX,
      y: state.vfY
    };

    state.shots.push(shot);
    state.score += frameScore;
    state.framesLeft -= 1;
    state.flashLife = 0.24;
    state.windCooldown = 0.45;
    state.events.push({ type: 'shutter', shot });

    if (state.framesLeft <= 0) {
      state.status = 'developed';
      state.events.push({ type: 'developed', total: state.score });
    }
    return shot;
  }

  const api = {
    FIXED_DT,
    W,
    H,
    MAX_FRAMES,
    VF_W,
    VF_H,
    SUBJECT_TYPES,
    todaySeed,
    createInitialState,
    moveViewfinder,
    stepFixed,
    snap
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SixFramesEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
