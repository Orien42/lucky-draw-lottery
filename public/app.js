'use strict';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const mod = (a, n) => ((a % n) + n) % n;
const rand = (a, b) => a + Math.random() * (b - a);

const MAX_NUMBER = 999999;
const MAX_COUNT = 60;

/* ───────── 设置与记录（保存在本机浏览器） ───────── */

const DEFAULTS = { min: 1, max: 100, count: 3, unique: true, exclude: true, sound: true };

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 隐私模式下仅保留在内存中 */ }
}

let settings = { ...DEFAULTS, ...load('lucky.settings', {}) };
if (validate(settings)) settings = { ...DEFAULTS };

let rounds = load('lucky.history', []);
rounds = Array.isArray(rounds)
  ? rounds.filter(r => r && Array.isArray(r.numbers) && r.numbers.every(Number.isInteger))
  : [];

let preset = load('lucky.preset', null);
if (!Array.isArray(preset) || !preset.length || preset.length > MAX_COUNT
  || !preset.every(n => Number.isInteger(n) && n >= 0 && n <= MAX_NUMBER)) preset = null;

let drawing = false;

/** 返回 null 表示有效，否则返回 { field, message }。 */
function validate(s) {
  const ok = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!ok(s.min, 0, MAX_NUMBER)) return { field: 'min', message: `最小号码需为 0 到 ${MAX_NUMBER} 的整数` };
  if (!ok(s.max, 0, MAX_NUMBER)) return { field: 'max', message: `最大号码需为 0 到 ${MAX_NUMBER} 的整数` };
  if (s.min > s.max) return { field: 'max', message: '最大号码不能小于最小号码' };
  if (!ok(s.count, 1, MAX_COUNT)) return { field: 'count', message: `每轮数量需为 1 到 ${MAX_COUNT} 的整数` };
  if (s.unique && s.count > s.max - s.min + 1) {
    return { field: 'count', message: `范围内只有 ${s.max - s.min + 1} 个号码，不够抽 ${s.count} 个不重复的` };
  }
  return null;
}

/* ───────── 抽号：使用加密级随机数，结果在滚动前已确定 ───────── */

function randomInt(n) {
  const limit = Math.floor(0x100000000 / n) * n; // 拒绝采样，避免取模偏差
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

const excludesPast = () => settings.unique && settings.exclude;

function pastNumbers() {
  return new Set(excludesPast() ? rounds.flatMap(r => r.numbers) : []);
}

function remaining() {
  let n = settings.max - settings.min + 1;
  for (const v of pastNumbers()) if (v >= settings.min && v <= settings.max) n--;
  return n;
}

function pick() {
  const { min, max, count, unique } = settings;
  if (!unique) return Array.from({ length: count }, () => min + randomInt(max - min + 1));
  const past = pastNumbers();
  const pool = [];
  for (let v = min; v <= max; v++) if (!past.has(v)) pool.push(v);
  for (let i = 0; i < count; i++) {
    const j = i + randomInt(pool.length - i);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/* 指定号码：只改变结果选取，原有的滚动、揭晓和庆祝流程保持不变 */

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function presetTargets() {
  if (!Array.isArray(preset) || !preset.length) return [];
  const { min, max, count, unique } = settings;
  const past = excludesPast() ? pastNumbers() : null;
  const picked = [];
  const used = new Set();
  for (const n of preset) {
    if (picked.length >= count) break;
    if (!Number.isInteger(n) || n < min || n > max) continue;
    if (unique && (used.has(n) || past.has(n))) continue;
    used.add(n);
    picked.push(n);
  }
  return picked;
}

function pickWithPreset() {
  const targets = presetTargets();
  if (!targets.length) return pick();
  const { min, max, count, unique } = settings;
  const result = targets.slice();
  if (unique) {
    const used = new Set(result);
    const past = pastNumbers();
    const pool = [];
    for (let v = min; v <= max; v++) if (!past.has(v) && !used.has(v)) pool.push(v);
    for (let i = 0; result.length < count; i++) {
      const j = i + randomInt(pool.length - i);
      [pool[i], pool[j]] = [pool[j], pool[i]];
      result.push(pool[i]);
    }
  } else {
    while (result.length < count) result.push(min + randomInt(max - min + 1));
  }
  return shuffle(result);
}

/* ───────── 音效：全部由 Web Audio 实时合成 ───────── */

const audio = {
  ctx: null, out: null,
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.out = this.ctx.createGain();
      this.out.gain.value = settings.sound ? 0.7 : 0;
      const comp = this.ctx.createDynamicsCompressor();
      this.out.connect(comp).connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  },
  setOn(on) {
    if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.7 : 0, this.ctx.currentTime, 0.02);
  },
  tone(freq, { at = 0, dur = 0.2, vol = 0.25, type = 'triangle', to = freq } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  },
  start() {
    [392, 523, 659, 784].forEach((f, i) => this.tone(f, { at: i * 0.09, dur: 0.18, type: 'square', vol: 0.12 }));
    this.tone(130, { at: 0.36, dur: 0.9, to: 520, type: 'sawtooth', vol: 0.09 });
  },
  tick(speed) { this.tone(700 + speed * 22, { dur: 0.035, type: 'square', vol: 0.06 }); },
  reveal(i) {
    const scale = [523, 587, 659, 784, 880, 1047];
    const f = scale[i % scale.length];
    this.tone(f, { dur: 0.5, vol: 0.3 });
    this.tone(f * 2, { dur: 0.7, vol: 0.13, type: 'sine' });
  },
  win() {
    [[523, 0], [523, 0.13], [523, 0.26], [698, 0.4], [880, 0.58], [784, 0.76], [1047, 0.94]].forEach(([f, at], i) => {
      const dur = i === 6 ? 1.3 : 0.26;
      this.tone(f, { at, dur, type: 'square', vol: 0.11 });
      this.tone(f * 1.26, { at, dur, vol: 0.13 });
      this.tone(f / 2, { at, dur, vol: 0.2 });
    });
    for (let i = 0; i < 10; i++) this.tone(rand(1500, 3200), { at: 1 + i * 0.09, dur: 0.3, type: 'sine', vol: 0.05 });
  },
  error() { this.tone(220, { dur: 0.3, to: 140, type: 'square', vol: 0.12 }); },
};

/* ───────── 彩纸与粒子 ───────── */

const fx = (() => {
  const canvas = $('fx');
  const g = canvas.getContext('2d');
  const COLORS = ['#ffc637', '#fff4dc', '#0d8a83', '#d9487a', '#2a62bd', '#ee7424'];
  let parts = [], raf = 0, last = 0, W = 0, H = 0;

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize);
  resize();

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.04);
    last = now;
    g.clearRect(0, 0, W, H);
    parts = parts.filter(p => (p.life -= dt) > 0 && p.y < H + 60);
    for (const p of parts) {
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy = p.vy * drag + H * 0.75 * p.weight * dt;
      p.phase += p.spin * dt;
      p.x += (p.vx + Math.sin(p.phase * 0.6) * H * 0.04 * p.weight) * dt;
      p.y += p.vy * dt;
      g.save();
      g.globalAlpha = Math.min(1, p.life * 1.6);
      g.translate(p.x, p.y);
      g.rotate(p.phase * 0.5);
      g.fillStyle = p.color;
      if (p.shape === 0) {
        g.beginPath(); g.arc(0, 0, p.size * 0.42, 0, 7); g.fill();
      } else {
        g.scale(1, Math.cos(p.phase)); // 模拟纸片翻转
        const w = p.shape === 1 ? p.size : p.size * 0.35;
        const h = p.shape === 1 ? p.size * 0.62 : p.size * 2;
        g.fillRect(-w / 2, -h / 2, w, h);
      }
      g.restore();
    }
    if (parts.length) raf = requestAnimationFrame(frame);
    else { raf = 0; g.clearRect(0, 0, W, H); }
  }

  /** angle 为弧度，speed 以屏幕高度/秒计，因此大小屏观感一致。 */
  function burst(x, y, { n = 40, angle = -Math.PI / 2, spread = Math.PI * 2, speed = 0.7, scale = 1, life = 3.5 } = {}) {
    if (calm.matches) n = Math.ceil(n / 4);
    n = Math.min(n, 900 - parts.length);
    for (let i = 0; i < n; i++) {
      const a = angle + rand(-0.5, 0.5) * spread;
      const v = speed * H * rand(0.3, 1);
      parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        size: Math.max(7, H * 0.016) * rand(0.6, 1.3) * scale,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        shape: Math.floor(Math.random() * 3),
        phase: rand(0, 6), spin: rand(4, 12), drag: rand(0.9, 1.7), weight: rand(0.6, 1), life: life * rand(0.6, 1),
      });
    }
    if (!raf && parts.length) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  function celebrate() {
    [0, 350, 800, 1400].forEach((wait, i) => setTimeout(() => {
      burst(0, H * 0.95, { n: 90, angle: -1.05, spread: 0.7, speed: 1.9, life: 5 });
      burst(W, H * 0.95, { n: 90, angle: -Math.PI + 1.05, spread: 0.7, speed: 1.9, life: 5 });
      if (i % 2) burst(rand(0.25, 0.75) * W, H * 0.25, { n: 70, speed: 0.9 });
    }, wait));
  }
  return { burst, celebrate };
})();

/* ───────── 玻璃摇奖球仓：滚动时小球被气流吹起 ───────── */

const globe = (() => {
  const canvas = $('globe');
  const g = canvas.getContext('2d');
  const COLORS = [['#ffc637', '#3a0f14'], ['#0d8a83', '#fff4dc'], ['#d9487a', '#fff4dc'], ['#fff4dc', '#3a0f14'], ['#2a62bd', '#fff4dc']];
  const R = 0.17; // 小球半径；球仓半径为 1
  const balls = Array.from({ length: 19 }, (_, i) => ({
    x: rand(-0.5, 0.5), y: rand(-0.5, 0.6), vx: 0, vy: 0, a: rand(-1, 1), color: COLORS[i % 5], label: '',
  }));
  let size = 0, dpr = 1, last = 0, energy = 0;

  function relabel() {
    for (const b of balls) b.label = String(settings.min + Math.floor(Math.random() * (settings.max - settings.min + 1)));
  }

  function step(dt) {
    for (const b of balls) {
      b.vy += 3.2 * dt;
      if (energy > 0.02) {
        if (b.y > 0.1) b.vy -= energy * (Math.abs(b.x) < 0.5 ? 26 : 9) * dt;
        b.vx += rand(-1, 1) * energy * 60 * dt;
        b.vy += rand(-1, 1) * energy * 40 * dt;
      }
      const damp = Math.exp(-0.7 * dt);
      b.vx *= damp; b.vy *= damp;
      const v = Math.hypot(b.vx, b.vy);
      if (v > 5) { b.vx *= 5 / v; b.vy *= 5 / v; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.a += b.vx * dt * 2;
      const d = Math.hypot(b.x, b.y), lim = 0.95 - R;
      if (d > lim) {
        const nx = b.x / d, ny = b.y / d, vn = b.vx * nx + b.vy * ny;
        b.x = nx * lim; b.y = ny * lim;
        if (vn > 0) { b.vx -= 1.7 * vn * nx; b.vy -= 1.7 * vn * ny; }
      }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const p = balls[i], q = balls[j];
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 0.001;
      if (d >= 2 * R) continue;
      const nx = dx / d, ny = dy / d, push = (2 * R - d) / 2;
      p.x -= nx * push; p.y -= ny * push; q.x += nx * push; q.y += ny * push;
      const vn = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
      if (vn < 0) {
        const k = vn * 0.8;
        p.vx += k * nx; p.vy += k * ny; q.vx -= k * nx; q.vy -= k * ny;
      }
    }
  }

  function draw() {
    const s = size / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size * 1.2);
    // 底座
    g.fillStyle = '#ffc637';
    g.beginPath(); g.moveTo(s * 0.55, s * 1.7); g.lineTo(s * 1.45, s * 1.7); g.lineTo(s * 1.66, s * 2.22); g.lineTo(s * 0.34, s * 2.22); g.fill();
    g.fillStyle = '#e39a1c'; g.fillRect(s * 0.34, s * 2.14, s * 1.32, s * 0.1);
    // 玻璃
    g.save();
    g.translate(s, s); g.scale(s * 0.96, s * 0.96);
    g.fillStyle = '#8c1a19';
    g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill();
    for (const b of balls) {
      g.save();
      g.translate(b.x, b.y); g.rotate(b.a);
      g.fillStyle = b.color[0];
      g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
      g.scale(0.01, 0.01); // 避免浏览器的最小字号限制
      g.fillStyle = b.color[1];
      g.font = `${[17, 17, 15, 12, 9.5, 8, 7][b.label.length]}px "Lucky Digits", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(b.label, 0, 1);
      g.restore();
      g.fillStyle = 'rgba(255,255,255,.45)';
      g.beginPath(); g.arc(b.x - R * 0.42, b.y - R * 0.5, R * 0.2, 0, 7); g.fill();
    }
    g.lineCap = 'round';
    g.strokeStyle = '#fff4dc'; g.lineWidth = 0.055;
    g.beginPath(); g.arc(0, 0, 0.97, 0, 7); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 0.07;
    g.beginPath(); g.arc(0, 0, 0.82, 3.5, 4.3); g.stroke();
    g.restore();
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.033);
    last = now;
    for (let i = 0; i < 3; i++) step(dt / 3);
    draw();
    requestAnimationFrame(frame);
  }

  new ResizeObserver(() => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    size = canvas.clientWidth;
    canvas.width = size * dpr; canvas.height = canvas.clientHeight * dpr;
  }).observe(canvas);

  relabel();
  requestAnimationFrame(frame);
  return { relabel, setEnergy(v) { energy = v; } };
})();

/* ───────── 号码滚筒 ───────── */

const reelsEl = $('reels'), stage = $('stage');
const STRIP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => `<b>${n}</b>`).join('');
let nums = []; // [{ el, digits: [{ el, strip, pos }] }]

function buildReels() {
  const digits = String(settings.max).length;
  reelsEl.innerHTML = Array.from({ length: settings.count }, (_, i) =>
    `<div class="num idle" style="--i:${i}">${`<div class="digit"><div class="strip">${STRIP}</div></div>`.repeat(digits)}</div>`
  ).join('');
  nums = [...reelsEl.children].map(el => ({
    el,
    digits: [...el.children].map(d => ({ el: d, strip: d.firstChild, pos: 0 })),
  }));
  document.body.classList.remove('won');
  fit();
}

/** 选出能让号码显示得最大的行列组合。 */
function fit() {
  const W = stage.clientWidth, H = stage.clientHeight, n = nums.length;
  if (!W || !H || !n) return;
  const GAP = 0.13, ratio = nums[0].digits.length * 0.66 + 0.4;
  let best = 0, cols = 1;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    const h = Math.min(W / (c * ratio + (c - 1) * GAP), H / (rows + (rows - 1) * GAP));
    if (h > best) { best = h; cols = c; }
  }
  const h = Math.floor(best * 0.97);
  reelsEl.style.setProperty('--h', `${h}px`);
  reelsEl.style.setProperty('--w', `${h * ratio}px`);
  reelsEl.style.width = `${Math.ceil(h * (cols * ratio + (cols - 1) * GAP)) + 2}px`;
}

function setPos(d, pos) {
  d.pos = pos;
  d.strip.style.transform = `translate3d(0,${-mod(pos, 10) / 11 * 100}%,0)`;
}

/** 速度曲线：匀加速 → 全速 → 平方减速，并精确停在目标数字上。时间单位为秒。 */
function makeMotion(from, target, cruise) {
  const UP = 1.1, DOWN = 2.6, TOP = 26;
  const eff = UP / 2 + cruise + DOWN / 3;
  let dist = Math.round(TOP * eff);
  dist += mod(target - from - dist, 10);
  const v = dist / eff, end = UP + cruise + DOWN;
  return {
    end,
    at(t) {
      if (t >= end) return { pos: from + dist, speed: 0 };
      if (t < UP) return { pos: from + v * t * t / (2 * UP), speed: v * t / UP };
      if (t < UP + cruise) return { pos: from + v * (t - UP / 2), speed: v };
      const left = (end - t) / DOWN;
      return { pos: from + dist - v * DOWN / 3 * left ** 3, speed: v * left * left };
    },
  };
}

function roll(numbers) {
  const width = nums[0].digits.length;
  const gap = Math.min(0.7, 6 / numbers.length); // 号码依次揭晓的间隔
  nums.forEach((num, i) => {
    num.done = false;
    num.el.className = 'num';
    const text = String(numbers[i]).padStart(width, '0');
    num.digits.forEach((d, k) => {
      d.el.classList.toggle('zero', k < width - String(numbers[i]).length);
      d.motion = makeMotion(Math.round(mod(d.pos, 10)), Number(text[k]), 1.3 + i * gap + k * 0.22);
    });
  });

  return new Promise(resolve => {
    const t0 = performance.now();
    let lastStep = -1, lastTick = 0;
    function frame(now) {
      const t = Math.max(0, (now - t0) / 1000);
      let lead = null;
      nums.forEach((num, i) => {
        if (num.done) return;
        let top = 0, finished = true;
        for (const d of num.digits) {
          const m = d.motion.at(t);
          setPos(d, m.pos);
          top = Math.max(top, m.speed);
          if (t < d.motion.end) finished = false;
          if (!lead || lead.num === num) lead = { num, ...m };
        }
        num.el.classList.toggle('fast', top > 9);
        if (finished) {
          num.done = true;
          num.el.classList.add('done');
          audio.reveal(i);
          const r = num.el.getBoundingClientRect();
          fx.burst(r.left + r.width / 2, r.top + r.height / 2, { n: numbers.length > 12 ? 12 : 36, speed: 0.8, life: 1.6, scale: 0.8 });
        }
      });
      if (nums.every(n => n.done)) { globe.setEnergy(0); return resolve(); }
      globe.setEnergy(Math.min(1, lead.speed / 24));
      const s = Math.floor(lead.pos);
      if (s !== lastStep && now - lastTick > 45) { lastStep = s; lastTick = now; audio.tick(lead.speed); }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}

/* ───────── 界面 ───────── */

function setStatus(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

function renderRule() {
  const { min, max, count, unique } = settings;
  const parts = [`号码 ${min} – ${max}`, `每轮 ${count} 个`, unique ? '不重复' : '允许重复'];
  if (excludesPast()) parts.push(`剩余 ${remaining()} 个可抽`);
  $('rule').textContent = parts.join('　');
}

function renderHistory(isNew = false) {
  const pad = n => String(n).padStart(2, '0');
  $('historyList').innerHTML = rounds.map((r, i) => {
    const d = new Date(Number(r.time) || 0);
    return `<li><div class="meta"><span>第 ${i + 1} 轮</span><span>${pad(d.getHours())}:${pad(d.getMinutes())}</span></div>`
      + `<div class="chips">${r.numbers.map(n => `<b>${n}</b>`).join('')}</div></li>`;
  }).reverse().join('');
  if (isNew) { $('historyList').firstChild.className = 'new'; $('historyList').scrollTop = 0; }
  $('historyEmpty').hidden = rounds.length > 0;
  $('historyList').hidden = rounds.length === 0;
  $('clearBtn').disabled = drawing || rounds.length === 0;
}

function setDrawing(on) {
  drawing = on;
  document.body.classList.toggle('rolling', on);
  $('startBtn').disabled = $('settingsBtn').disabled = on;
  $('startLabel').textContent = on ? '摇号中' : rounds.length ? '再摇一轮' : '开始摇号';
  $('clearBtn').disabled = on || rounds.length === 0;
}

async function draw() {
  if (drawing || $('settings').open) return;
  audio.unlock();
  const left = remaining();
  if (settings.unique && left < settings.count) {
    audio.error();
    setStatus(`只剩 ${left} 个号码可抽，请清空记录或修改设置`, true);
    return;
  }
  const numbers = pickWithPreset();
  resetClear();
  setDrawing(true);
  document.body.classList.remove('won');
  setStatus('好运转动中，请看大屏幕');
  audio.start();
  await roll(numbers);
  rounds.push({ time: Date.now(), numbers });
  store('lucky.history', rounds);
  setDrawing(false);
  renderHistory(true);
  renderRule();
  setStatus(numbers.length > 5 ? `恭喜以上 ${numbers.length} 个幸运号码` : `恭喜 ${numbers.join('、')} 号`);
  document.body.classList.add('won');
  audio.win();
  fx.celebrate();
}

$('startBtn').addEventListener('click', draw);

/* 清空记录：需点两次，防止现场误触 */
let clearTimer = 0;
function resetClear() {
  clearTimeout(clearTimer);
  clearTimer = 0;
  $('clearBtn').textContent = '清空';
  $('clearBtn').classList.remove('sure');
}
$('clearBtn').addEventListener('click', () => {
  if (drawing) return;
  if (!clearTimer) {
    $('clearBtn').textContent = '确认清空？';
    $('clearBtn').classList.add('sure');
    clearTimer = setTimeout(resetClear, 3500);
    return;
  }
  resetClear();
  rounds = [];
  store('lucky.history', rounds);
  buildReels();
  renderHistory();
  renderRule();
  setDrawing(false);
  setStatus('记录已清空，全部号码重新参与');
});

/* 设置面板 */
const dialog = $('settings');
const fields = { min: $('minIn'), max: $('maxIn'), count: $('countIn') };

function readForm() {
  const num = el => el.value.trim() === '' ? NaN : Number(el.value);
  return {
    ...settings,
    min: num(fields.min), max: num(fields.max), count: num(fields.count),
    unique: $('uniqueIn').checked, exclude: $('excludeIn').checked,
  };
}
function checkForm() {
  const next = readForm(), err = validate(next);
  for (const [k, el] of Object.entries(fields)) el.setAttribute('aria-invalid', String(err?.field === k));
  $('excludeIn').disabled = !next.unique;
  $('formHint').classList.toggle('ok', !err);
  $('formHint').textContent = err ? err.message : `范围内共 ${next.max - next.min + 1} 个号码`;
  return err ? null : next;
}
$('settingsBtn').addEventListener('click', () => {
  if (drawing) return;
  for (const k in fields) fields[k].value = settings[k];
  $('uniqueIn').checked = settings.unique;
  $('excludeIn').checked = settings.exclude;
  checkForm();
  dialog.showModal();
});
$('settingsForm').addEventListener('input', checkForm);
$('settingsForm').addEventListener('submit', e => {
  e.preventDefault();
  const next = checkForm();
  if (!next) {
    dialog.querySelector('[aria-invalid=true]')?.focus();
    return;
  }
  settings = next;
  store('lucky.settings', settings);
  dialog.close();
  buildReels();
  globe.relabel();
  renderRule();
  setStatus('设置已保存，可以开始摇号');
});
$('cancelBtn').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => $('startBtn').focus()); // 关闭后可直接按空格开始

/* 号码预设：只由快捷键唤出，不占用主界面 */
const presetDialog = $('presetDialog');

function renderPresetState() {
  const state = $('presetState'), clear = $('presetClearBtn');
  if (!preset || !preset.length) {
    state.textContent = '当前没有指定号码';
    clear.disabled = true;
    return;
  }
  clear.disabled = false;
  let text = `当前指定：${preset.join(' · ')}（持续生效）`;
  const notes = [];
  if (preset.length > settings.count) notes.push(`超过每轮抽取数量 ${settings.count}，多出的号码暂不生效`);
  const outside = preset.filter(n => n < settings.min || n > settings.max);
  if (outside.length) notes.push(`${outside.join('、')} 不在当前范围 ${settings.min} – ${settings.max} 内，暂不生效`);
  if (excludesPast()) {
    const past = pastNumbers();
    const used = [...new Set(preset.filter(n => past.has(n)))];
    if (used.length) notes.push(`${used.join('、')} 已在往轮开出，开启排除往轮已中号码时不会再次出现`);
  }
  state.textContent = notes.length ? `${text}；${notes.join('；')}` : text;
}

function togglePresetPanel() {
  if (drawing || dialog.open) return;
  if (presetDialog.open) {
    presetDialog.close();
    return;
  }
  $('presetIn').value = preset ? preset.join(', ') : '';
  $('presetHint').textContent = '';
  $('presetIn').removeAttribute('aria-invalid');
  renderPresetState();
  presetDialog.showModal();
  $('presetIn').focus();
  $('presetIn').select();
}

function parsePresetInput(raw) {
  const text = String(raw || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).trim();
  if (!text) return { error: '请输入要指定的号码' };
  const parts = text.split(/[\s,，、;；]+/).filter(Boolean);
  const nums = [];
  const seen = new Set();
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return { error: `「${part}」不是有效号码` };
    const n = Number(part);
    if (!Number.isSafeInteger(n) || n > MAX_NUMBER) return { error: `号码 ${part} 超出支持范围` };
    if (n < settings.min || n > settings.max) return { error: `号码 ${n} 不在当前范围 ${settings.min} – ${settings.max} 内` };
    if (settings.unique && seen.has(n)) return { error: `号码 ${n} 重复了` };
    seen.add(n);
    nums.push(n);
  }
  if (nums.length > settings.count) return { error: `最多指定 ${settings.count} 个号码（当前每轮抽取 ${settings.count} 个）` };
  if (excludesPast()) {
    const past = pastNumbers();
    const used = [...new Set(nums.filter(n => past.has(n)))];
    if (used.length) return { error: `号码 ${used.join('、')} 已在往轮开出；请先清空记录或关闭「排除往轮已中号码」` };
  }
  return { nums };
}

$('presetIn').addEventListener('input', () => {
  $('presetIn').removeAttribute('aria-invalid');
  $('presetHint').textContent = '';
});
$('presetForm').addEventListener('submit', e => {
  e.preventDefault();
  const parsed = parsePresetInput($('presetIn').value);
  if (parsed.error) {
    $('presetIn').setAttribute('aria-invalid', 'true');
    $('presetHint').textContent = parsed.error;
    $('presetIn').focus();
    return;
  }
  preset = parsed.nums;
  store('lucky.preset', preset);
  presetDialog.close();
});
$('presetClearBtn').addEventListener('click', () => {
  preset = null;
  store('lucky.preset', null);
  $('presetIn').value = '';
  $('presetHint').textContent = '';
  $('presetIn').removeAttribute('aria-invalid');
  presetDialog.close();
});
$('presetCancelBtn').addEventListener('click', () => presetDialog.close());

/* 音效开关 */
function renderSound() { $('soundBtn').setAttribute('aria-pressed', String(settings.sound)); }
$('soundBtn').addEventListener('click', () => {
  settings.sound = !settings.sound;
  store('lucky.settings', settings);
  renderSound();
  audio.unlock();
  audio.setOn(settings.sound);
  if (settings.sound) audio.reveal(3);
});

/* 全屏 */
const fullEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const requestFull = root.requestFullscreen || root.webkitRequestFullscreen;
function toggleFull() {
  if (!requestFull) return;
  const result = fullEl()
    ? (document.exitFullscreen || document.webkitExitFullscreen).call(document)
    : requestFull.call(root);
  result?.catch?.(() => setStatus('浏览器未允许全屏，可按 F11 键', true));
}
$('fullBtn').hidden = !requestFull;
$('fullBtn').addEventListener('click', toggleFull);
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => { $('fullLabel').textContent = fullEl() ? '退出全屏' : '全屏'; });
}

/* 鼠标点过按钮后移除焦点，避免空格键误触上一个按钮 */
document.addEventListener('click', e => {
  if (e.detail > 0 && !dialog.open) e.target.closest('button')?.blur();
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.altKey && e.shiftKey && e.code === 'KeyP') {
    e.preventDefault();
    if (!e.repeat) togglePresetPanel();
    return;
  }
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || dialog.open || presetDialog.open || e.target.closest?.('button, input')) return;
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); draw(); }
  else if (e.key.toLowerCase() === 'f') toggleFull();
});

/* 机身灯泡：沿边框均匀排布 */
function layoutBulbs() {
  const box = $('bulbs'), W = box.clientWidth, H = box.clientHeight;
  const gap = parseFloat(getComputedStyle(root).fontSize) * 2.6;
  const nx = Math.max(2, Math.round(W / gap)), ny = Math.max(2, Math.round(H / gap));
  const pts = [];
  for (let i = 1; i < nx; i++) pts.push([i / nx, 0]);
  for (let i = 1; i < ny; i++) pts.push([1, i / ny]);
  for (let i = nx - 1; i > 0; i--) pts.push([i / nx, 1]);
  for (let i = ny - 1; i > 0; i--) pts.push([0, i / ny]);
  box.innerHTML = pts.map(([x, y]) => `<i style="left:${x * 100}%;top:${y * 100}%"></i>`).join('');
}

new ResizeObserver(fit).observe(stage);
new ResizeObserver(layoutBulbs).observe($('machine'));

buildReels();
renderRule();
renderHistory();
renderSound();
setDrawing(false);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
