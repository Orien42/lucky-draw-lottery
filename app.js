'use strict';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const mod = (a, n) => ((a % n) + n) % n;
const rand = (a, b) => a + Math.random() * (b - a);

const MAX_NUMBER = 999999;
const MAX_COUNT = 60;
const STORAGE_KEY = 'lucky-draw-v1';

let settings = {
  min: 1,
  max: 100,
  count: 1,
  unique: true,
  exclude: true
};

let history = [];
let drawn = new Set();
let preset = null;
let rolling = false;
let soundOn = true;
let audioCtx = null;

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data.settings) settings = { ...settings, ...data.settings };
      if (Array.isArray(data.history)) history = data.history;
      if (Array.isArray(data.drawn)) drawn = new Set(data.drawn);
      if (Array.isArray(data.preset)) {
        const list = [...new Set(data.preset.filter(n => Number.isInteger(n) && n >= 0 && n <= MAX_NUMBER))];
        preset = list.length ? list : null;
      }
    }
  } catch (e) {}
  applySettings();
  renderHistory();
  updateRule();
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      settings,
      history,
      drawn: [...drawn],
      preset
    }));
  } catch (e) {}
}

function applySettings() {
  $('minIn').value = settings.min;
  $('maxIn').value = settings.max;
  $('countIn').value = settings.count;
  $('uniqueIn').checked = settings.unique;
  $('excludeIn').checked = settings.exclude;
}

function updateRule() {
  const range = settings.max - settings.min + 1;
  let text = `范围 ${settings.min} ~ ${settings.max} · 每轮 ${settings.count} 个`;
  if (settings.unique) text += ' · 本轮不重复';
  if (settings.exclude) text += ' · 排除已中';
  $('rule').textContent = text;
}

function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function beep(freq = 440, dur = 0.08, type = 'sine', vol = 0.15) {
  if (!soundOn) return;
  try {
    const ctx = ensureAudio();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = vol;
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
  } catch (e) {}
}

function fanfare() {
  if (!soundOn) return;
  [523, 659, 784, 1046].forEach((f, i) => {
    setTimeout(() => beep(f, 0.15, 'triangle', 0.12), i * 80);
  });
}

function confetti() {
  const canvas = $('fx');
  const ctx = canvas.getContext('2d');
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const pieces = Array.from({ length: 120 }, () => ({
    x: rand(0, canvas.width),
    y: rand(-canvas.height, 0),
    w: rand(6, 12),
    h: rand(8, 16),
    vx: rand(-3, 3),
    vy: rand(2, 6),
    rot: rand(0, 360),
    vr: rand(-8, 8),
    color: `hsl(${rand(0, 60)}, 90%, 55%)`
  }));
  let frame = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.vy += 0.08;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot * Math.PI / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    frame++;
    if (frame < 120) requestAnimationFrame(draw);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  draw();
}

function renderHistory() {
  const list = $('historyList');
  const empty = $('historyEmpty');
  list.innerHTML = '';
  if (!history.length) {
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';
  history.slice().reverse().forEach(item => {
    const li = document.createElement('li');
    const time = document.createElement('span');
    time.className = 'time';
    time.textContent = item.time;
    li.appendChild(time);
    item.numbers.forEach(n => {
      const span = document.createElement('span');
      span.className = 'n';
      span.textContent = n;
      li.appendChild(span);
    });
    list.appendChild(li);
  });
}

function validateSettings() {
  let min = +$('minIn').value;
  let max = +$('maxIn').value;
  let count = +$('countIn').value;
  const unique = $('uniqueIn').checked;
  const exclude = $('excludeIn').checked;
  const hint = $('formHint');
  if (isNaN(min) || isNaN(max) || isNaN(count)) {
    hint.textContent = '请输入有效数字';
    return null;
  }
  min = Math.max(0, Math.min(MAX_NUMBER, Math.floor(min)));
  max = Math.max(0, Math.min(MAX_NUMBER, Math.floor(max)));
  count = Math.max(1, Math.min(MAX_COUNT, Math.floor(count)));
  if (min > max) [min, max] = [max, min];
  const range = max - min + 1;
  if (unique && count > range) {
    hint.textContent = `范围只有 ${range} 个号码，无法不重复抽取 ${count} 个`;
    return null;
  }
  if (exclude && unique) {
    const available = range - drawn.size;
    if (count > available && available > 0) {
      hint.textContent = `排除已中后仅剩 ${available} 个可用号码`;
    } else if (available <= 0) {
      hint.textContent = '所有号码都已抽过，请清空记录或关闭「排除往轮」';
      return null;
    }
  }
  hint.textContent = '';
  return { min, max, count, unique, exclude };
}

function parsePresetInput(str) {
  const parts = str.split(/[\s,，、]+/).filter(Boolean);
  const nums = [];
  for (const p of parts) {
    const n = parseInt(p, 10);
    if (isNaN(n) || n < 0 || n > MAX_NUMBER) {
      return { error: `无效号码：${p}` };
    }
    nums.push(n);
  }
  const uniqueNums = [...new Set(nums)];
  if (uniqueNums.length === 0) return { error: '请至少输入一个号码' };
  if (uniqueNums.length > settings.count) {
    return { error: `最多只能指定 ${settings.count} 个号码（当前抽取数量）` };
  }
  return { nums: uniqueNums };
}

function presetNumbers() {
  if (!Array.isArray(preset) || !preset.length) return [];
  const result = [];
  for (const n of preset) {
    if (n >= settings.min && n <= settings.max) result.push(n);
  }
  return result.slice(0, settings.count);
}

function pickNumbers() {
  const forced = presetNumbers();
  if (forced.length >= settings.count) return forced.slice(0, settings.count);
  const need = settings.count - forced.length;
  const pool = [];
  for (let i = settings.min; i <= settings.max; i++) {
    if (settings.exclude && drawn.has(i)) continue;
    if (forced.includes(i)) continue;
    pool.push(i);
  }
  const extra = [];
  const used = new Set(forced);
  while (extra.length < need && pool.length) {
    const idx = Math.floor(Math.random() * pool.length);
    const n = pool.splice(idx, 1)[0];
    if (settings.unique && used.has(n)) continue;
    extra.push(n);
    used.add(n);
  }
  return forced.concat(extra);
}

function createReels(count) {
  const reels = $('reels');
  reels.innerHTML = '';
  const els = [];
  for (let i = 0; i < count; i++) {
    const div = document.createElement('div');
    div.className = 'reel';
    const num = document.createElement('div');
    num.className = 'num';
    num.textContent = '0';
    div.appendChild(num);
    reels.appendChild(div);
    els.push({ el: div, num });
  }
  return els;
}

function animateReel(reel, final, duration, delay) {
  return new Promise(resolve => {
    setTimeout(() => {
      const start = performance.now();
      const from = Math.floor(rand(0, 100));
      function tick(now) {
        const t = Math.min(1, (now - start) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        const speed = Math.max(0.05, 1 - ease);
        if (t < 1) {
          const n = Math.floor(from + (final - from) * ease + rand(-30, 30) * speed);
          reel.num.textContent = Math.abs(n % 1000);
          requestAnimationFrame(tick);
        } else {
          reel.num.textContent = final;
          reel.el.classList.add('stopped');
          beep(600 + final % 200, 0.12, 'square', 0.1);
          resolve();
        }
      }
      requestAnimationFrame(tick);
    }, delay);
  });
}

async function startDraw() {
  if (rolling) return;
  const nums = pickNumbers();
  if (!nums.length) {
    $('status').textContent = '没有可用号码了，请调整设置或清空记录';
    return;
  }
  rolling = true;
  $('startBtn').disabled = true;
  $('status').textContent = '摇号中...';
  beep(220, 0.1);

  const reels = createReels(nums.length);
  const bulbs = $('bulbs');
  bulbs.innerHTML = '';
  for (let i = 0; i < 12; i++) {
    const s = document.createElement('span');
    bulbs.appendChild(s);
  }
  const bulbTimer = setInterval(() => {
    [...bulbs.children].forEach(b => b.classList.toggle('on', Math.random() > 0.5));
  }, 120);

  const promises = nums.map((n, i) =>
    animateReel(reels[i], n, 1800 + i * 200, i * 150)
  );
  await Promise.all(promises);
  clearInterval(bulbTimer);
  [...bulbs.children].forEach(b => b.classList.add('on'));

  fanfare();
  confetti();
  nums.forEach(n => drawn.add(n));
  const now = new Date();
  const time = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
  history.push({ time, numbers: nums });
  save();
  renderHistory();
  $('status').textContent = `开奖结果：${nums.join(' · ')}`;
  rolling = false;
  $('startBtn').disabled = false;
}

function togglePresetPanel() {
  const dlg = $('preset');
  if (!dlg) return;
  if (dlg.open) {
    dlg.close();
    return;
  }
  $('presetIn').value = preset ? preset.join(', ') : '';
  $('presetHint').textContent = '';
  dlg.showModal();
  $('presetIn').focus();
  $('presetIn').select();
}

// UI events
$('startBtn').addEventListener('click', startDraw);
$('soundBtn').addEventListener('click', () => {
  soundOn = !soundOn;
  $('soundBtn').setAttribute('aria-pressed', soundOn);
  if (soundOn) beep(880, 0.08);
});
$('settingsBtn').addEventListener('click', () => {
  applySettings();
  $('formHint').textContent = '';
  $('settings').showModal();
});
$('cancelBtn').addEventListener('click', () => $('settings').close());
$('settingsForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = validateSettings();
  if (!v) return;
  settings = v;
  save();
  updateRule();
  $('settings').close();
});
$('clearBtn').addEventListener('click', () => {
  if (!confirm('确定清空所有开奖记录？已中号码将重新可用。')) return;
  history = [];
  drawn.clear();
  save();
  renderHistory();
  $('status').textContent = '记录已清空，准备就绪';
});
$('presetForm').addEventListener('submit', e => {
  e.preventDefault();
  const parsed = parsePresetInput($('presetIn').value);
  if (parsed.error) {
    $('presetHint').textContent = parsed.error;
    return;
  }
  preset = parsed.nums;
  save();
  $('preset').close();
});
$('presetClearBtn').addEventListener('click', () => {
  preset = null;
  save();
  $('presetIn').value = '';
  $('presetHint').textContent = '';
  $('preset').close();
});
$('presetCancelBtn').addEventListener('click', () => $('preset').close());
$('fullBtn').addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.();
    $('fullLabel').textContent = '退出全屏';
  } else {
    document.exitFullscreen?.();
    $('fullLabel').textContent = '全屏';
  }
});
document.addEventListener('fullscreenchange', () => {
  $('fullLabel').textContent = document.fullscreenElement ? '退出全屏' : '全屏';
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.altKey && e.shiftKey && e.code === 'KeyP') {
    e.preventDefault();
    if (!e.repeat) togglePresetPanel();
    return;
  }
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    startDraw();
  }
  if (e.code === 'KeyF') {
    e.preventDefault();
    $('fullBtn').click();
  }
});

// globe decoration (simple)
(function () {
  const c = $('globe');
  if (!c) return;
  const ctx = c.getContext('2d');
  function resize() {
    c.width = c.clientWidth * devicePixelRatio;
    c.height = c.clientHeight * devicePixelRatio;
  }
  resize();
  addEventListener('resize', resize);
  let t = 0;
  function draw() {
    t += 0.02;
    ctx.clearRect(0, 0, c.width, c.height);
    const cx = c.width / 2, cy = c.height / 2, r = Math.min(cx, cy) * 0.7;
    ctx.strokeStyle = '#d9341f55';
    ctx.lineWidth = 2 * devicePixelRatio;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = t + i * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }
    requestAnimationFrame(draw);
  }
  draw();
})();

load();
