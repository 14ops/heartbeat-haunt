// Heartbeat Haunt page: signals in, game loop, drawing and sound.
import { CONFIG, clockLabel, newGame, nightSummary, startCalibration, step } from './game-core.js';

const $ = (id) => document.getElementById(id);
const token = new URLSearchParams(location.search).get('t') || '';

let game = newGame();
let signal = null;
let mode = 'camera';
let lightHeld = false;
let simBreathSlow = false;
let lastFrame = 0;
let events = null;

// ── screens ────────────────────────────────────────────────────────────────

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.id === id);
}

$('agree').addEventListener('click', () => {
  audio.init();
  connect();
  game = startCalibration(newGame());
  show('calibrate');
  requestAnimationFrame(loop);
});

$('again').addEventListener('click', () => {
  stopBreather();
  game = startCalibration(newGame());
  show('calibrate');
});

// ── signals ────────────────────────────────────────────────────────────────

function connect() {
  if (events) return;
  events = new EventSource(`/events?t=${encodeURIComponent(token)}`);
  events.addEventListener('hello', (e) => {
    mode = JSON.parse(e.data).mode;
    $('sim-panel').hidden = mode !== 'sim';
  });
  events.onmessage = (e) => { signal = JSON.parse(e.data); };
  events.onerror = () => { $('night-hint').textContent = 'Lost the game server. Is it still running?'; };
}

function sim(body) {
  if (mode !== 'sim') return;
  fetch('/sim', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Haunt-Token': token },
    body: JSON.stringify(body) });
}

// ── input ──────────────────────────────────────────────────────────────────

const simTalking = { on: false };
const simAway = { on: false };
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { lightHeld = true; e.preventDefault(); }
  if (mode !== 'sim' || e.repeat) return;
  if (e.key === 'ArrowUp') sim({ nudge: 8 });
  if (e.key === 'ArrowDown') sim({ nudge: -8 });
  if (e.key === 't' || e.key === 'T') { simTalking.on = !simTalking.on; sim({ talking: simTalking.on }); }
  if (e.key === 'f' || e.key === 'F') { simAway.on = !simAway.on; sim({ faceOk: !simAway.on }); }
  if (e.key === 'b' || e.key === 'B') simBreathSlow = !simBreathSlow;
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') lightHeld = false; });
const lightBtn = $('light-btn');
for (const ev of ['pointerdown']) lightBtn.addEventListener(ev, () => { lightHeld = true; });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) lightBtn.addEventListener(ev, () => { lightHeld = false; });

// ── loop ───────────────────────────────────────────────────────────────────

function loop(now) {
  const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
  lastFrame = now;
  const sig = signal && mode === 'sim' && simBreathSlow ? { ...signal, breathing: 8 } : signal;
  const before = game.phase;
  game = step(game, dt, sig, { light: lightHeld });
  for (const ev of game.events) onEvent(ev);

  if (game.phase === 'calibrate') drawCalibration(sig);
  if (game.phase === 'night') { drawHud(sig); drawHall(); drawMonitor(sig, now); }
  if (game.phase !== before && (game.phase === 'won' || game.phase === 'lost')) endNight();
  if (game.phase === 'won' || game.phase === 'lost') $('end-pulse').textContent = fmt(sig?.pulse);

  audio.heartbeat(now, game.phase === 'night' || game.phase === 'calibrate' ? sig?.pulse : null);
  requestAnimationFrame(loop);
}

function onEvent(ev) {
  if (ev === 'night-starts') show('night');
  if (ev === 'footstep') audio.footstep(game.creature / CONFIG.hallLength);
  if (ev === 'heard-you') { setStatus('It heard you.', true); audio.footstep(1); }
  if (ev === 'at-door') { setStatus('It\'s at your door. Light!', true); shake(); audio.scrape(); }
  if (ev === 'scared-off') { setStatus('It backed off. For now.'); audio.hiss(); }
}

function setStatus(text, danger = false) {
  $('status').textContent = text;
  $('status').classList.toggle('danger', danger);
}

function shake() {
  document.body.classList.remove('shake');
  void document.body.offsetWidth;
  document.body.classList.add('shake');
}

// ── calibration screen ─────────────────────────────────────────────────────

function drawCalibration(sig) {
  $('cal-pulse').textContent = fmt(sig?.pulse);
  $('cal-bar').style.width = `${Math.min(100, (game.time / CONFIG.calibrateSeconds) * 100)}%`;
  $('cal-hint').textContent = sig?.hint || (game.time >= CONFIG.calibrateSeconds ? 'Still waiting for a steady pulse...' : '');
}

// ── night screen ───────────────────────────────────────────────────────────

function drawHud(sig) {
  $('clock').textContent = clockLabel(game);
  $('pulse').textContent = fmt(sig?.pulse);
  $('baseline').textContent = game.baseline ? `(rest ${Math.round(game.baseline)})` : '';
  $('breath').textContent = fmt(sig?.breathing);
  $('battery').textContent = Math.round(game.battery);
  $('night-hint').textContent = game.away ? 'You left the camera. It can walk freely.' : (sig?.hint || '');
  lightBtn.classList.toggle('on', game.lightOn);
  if (game.creature < CONFIG.hallLength && game.creature < 3) {
    if (game.stress > 0.8) setStatus('Your heart is pounding. It\'s coming faster.', true);
    else if (game.calm) setStatus('Slow breaths. It\'s slowing down.');
    else if (!$('status').classList.contains('danger')) setStatus('It\'s quiet.');
  } else if (game.creature < CONFIG.hallLength) {
    setStatus('It\'s close.', true);
  }
}

const hall = $('hall');
const hctx = hall.getContext('2d');

function drawHall() {
  const W = hall.width; const H = hall.height;
  const cx = W / 2; const cy = H * 0.48;
  hctx.fillStyle = '#000';
  hctx.fillRect(0, 0, W, H);

  // Corridor in one-point perspective: 6 frames from the door (near) to the far end.
  const frames = CONFIG.hallLength + 1;
  const flicker = 0.85 + Math.random() * 0.15 * (game.stress + 0.2);
  for (let i = frames; i >= 0; i -= 1) {
    const s = Math.pow(0.68, i);
    const w = W * 0.92 * s; const h = H * 0.95 * s;
    const shade = Math.round(28 * s * flicker + 4);
    hctx.strokeStyle = `rgb(${shade + 10},${shade + 8},${shade + 6})`;
    hctx.lineWidth = Math.max(1, 3 * s);
    hctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
    if (i % 2 === 0 && i > 0) {
      hctx.fillStyle = `rgba(255,240,200,${0.04 * s * flicker})`;
      hctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    }
  }

  // The creature: far away when creature = 0, filling the doorway at hallLength.
  const depth = CONFIG.hallLength - game.creature; // rooms away
  const s = Math.pow(0.68, depth + 0.4);
  const ch = H * 0.9 * s; const cw = ch * 0.42;
  const fx = cx + Math.sin(performance.now() / 700) * 6 * s;
  const fy = cy + H * 0.95 * s / 2 - ch;
  hctx.fillStyle = '#050505';
  hctx.beginPath();
  hctx.ellipse(fx, fy + ch * 0.16, cw * 0.32, ch * 0.16, 0, 0, Math.PI * 2);
  hctx.fill();
  hctx.beginPath();
  hctx.moveTo(fx - cw / 2, fy + ch);
  hctx.quadraticCurveTo(fx - cw * 0.55, fy + ch * 0.35, fx, fy + ch * 0.28);
  hctx.quadraticCurveTo(fx + cw * 0.55, fy + ch * 0.35, fx + cw / 2, fy + ch);
  hctx.fill();
  const glow = 0.5 + 0.5 * Math.sin(performance.now() / (180 - 100 * Math.min(1, game.stress)));
  hctx.fillStyle = `rgba(229,72,77,${0.55 + 0.45 * glow})`;
  for (const dx of [-0.09, 0.09]) {
    hctx.beginPath();
    hctx.arc(fx + cw * dx, fy + ch * 0.15, Math.max(1.5, cw * 0.035), 0, Math.PI * 2);
    hctx.fill();
  }

  // Flashlight cone.
  if (game.lightOn) {
    const g = hctx.createRadialGradient(cx, cy + 60, 10, cx, cy, W * 0.45);
    g.addColorStop(0, 'rgba(255,240,190,0.55)');
    g.addColorStop(1, 'rgba(255,240,190,0)');
    hctx.fillStyle = g;
    hctx.fillRect(0, 0, W, H);
  }

  // Vignette that tightens with stress.
  const v = hctx.createRadialGradient(cx, cy, H * (0.45 - 0.15 * Math.min(1, game.stress)), cx, cy, W * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(${Math.round(60 * game.stress)},0,0,0.92)`);
  hctx.fillStyle = v;
  hctx.fillRect(0, 0, W, H);

  if (game.creature >= CONFIG.hallLength) {
    const left = Math.max(0, CONFIG.doorGrace - game.atDoorFor);
    hctx.fillStyle = 'rgba(229,72,77,0.9)';
    hctx.font = 'bold 28px system-ui';
    hctx.textAlign = 'center';
    hctx.fillText(`HOLD THE LIGHT  ${left.toFixed(1)}s`, cx, H - 24);
  }
}

const mon = $('monitor');
const mctx = mon.getContext('2d');
const trace = [];

function drawMonitor(sig, now) {
  const W = mon.width; const H = mon.height;
  const bpm = sig?.pulse || 0;
  const period = bpm ? 60000 / bpm : Infinity;
  const phase = (now % period) / period;
  // ECG-looking bump drawn from the real beat timing (not a real ECG).
  let y = 0;
  if (phase < 0.04) y = -0.15;
  else if (phase < 0.07) y = 0.9;
  else if (phase < 0.10) y = -0.35;
  else if (phase > 0.30 && phase < 0.40) y = 0.18;
  trace.push(y);
  while (trace.length > W / 3) trace.shift();
  mctx.fillStyle = '#030806';
  mctx.fillRect(0, 0, W, H);
  mctx.strokeStyle = game.stress > 0.8 ? '#e5484d' : '#4cc38a';
  mctx.lineWidth = 2;
  mctx.beginPath();
  trace.forEach((v, i) => {
    const x = i * 3; const py = H / 2 - v * H * 0.4;
    if (i === 0) mctx.moveTo(x, py); else mctx.lineTo(x, py);
  });
  mctx.stroke();
}

// ── end screen ─────────────────────────────────────────────────────────────

function endNight() {
  const sum = nightSummary(game);
  const won = game.phase === 'won';
  $('end-title').textContent = won ? '6 AM. You made it.' : 'It found you.';
  $('end-text').textContent = won
    ? 'The sun is up and the hall is empty. Your heart did most of the work tonight.'
    : `It reached you at ${sum.reachedHour}. It heard every beat.`;
  if (!won) audio.scream();
  $('end-stats').innerHTML = '';
  for (const [label, value] of [['Resting', sum.baseline], ['Average', sum.average], ['Peak', sum.peak]]) {
    const d = document.createElement('div');
    d.innerHTML = `<span class="small">${label}</span><b>${fmt(value)} bpm</b>`;
    $('end-stats').appendChild(d);
  }
  $('end-base').textContent = fmt(sum.baseline);
  drawChart(game.pulseLog, game.baseline);
  show('end');
  startBreather();
}

function drawChart(log, baseline) {
  const c = $('night-chart'); const ctx = c.getContext('2d');
  const W = c.width; const H = c.height; const pad = 30;
  ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, 0, W, H);
  if (log.length < 2) return;
  const vals = log.map(([, v]) => v).concat(baseline || []);
  const lo = Math.min(...vals) - 5; const hi = Math.max(...vals) + 5;
  const tMax = Math.max(CONFIG.nightSeconds, log[log.length - 1][0]);
  const X = (t) => pad + (t / tMax) * (W - pad * 2);
  const Y = (v) => H - pad - ((v - lo) / (hi - lo)) * (H - pad * 2);
  if (baseline) {
    ctx.strokeStyle = '#4cc38a'; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.moveTo(pad, Y(baseline)); ctx.lineTo(W - pad, Y(baseline)); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 2; ctx.beginPath();
  log.forEach(([t, v], i) => (i ? ctx.lineTo(X(t), Y(v)) : ctx.moveTo(X(t), Y(v))));
  ctx.stroke();
  ctx.fillStyle = '#8b8f98'; ctx.font = '12px system-ui';
  ctx.fillText('12 AM', pad, H - 8); ctx.fillText('6 AM', W - pad - 30, H - 8);
  ctx.fillText(`${Math.round(hi)} bpm`, 2, pad); ctx.fillText(`${Math.round(lo)} bpm`, 2, H - pad);
}

let breatherTimer = null;
function startBreather() {
  const dot = $('breather-dot'); const cue = $('breathe-cue');
  let inhale = true;
  const cycle = () => {
    dot.classList.toggle('in', inhale);
    dot.classList.toggle('out', !inhale);
    cue.textContent = inhale ? 'Breathe in for 4...' : 'Breathe out for 6...';
    breatherTimer = setTimeout(cycle, inhale ? 4000 : 6000);
    inhale = !inhale;
  };
  cycle();
}
function stopBreather() { clearTimeout(breatherTimer); }

// ── sound (synthesised, no audio files) ────────────────────────────────────

const audio = {
  ctx: null,
  nextBeat: 0,
  init() {
    if (!this.ctx) this.ctx = new AudioContext();
  },
  tone(freq, dur, gain = 0.3, type = 'sine', at = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * 0.5), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + dur);
  },
  noise(dur, gain = 0.2, filterFreq = 800) {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(this.ctx.destination); src.start();
  },
  // Your own heartbeat, played at the rate the camera measures.
  heartbeat(now, bpm) {
    if (!this.ctx || !bpm) return;
    if (now < this.nextBeat) return;
    this.nextBeat = now + 60000 / bpm;
    const loud = 0.25 + 0.35 * Math.min(1, game.stress);
    this.tone(60, 0.12, loud); this.tone(52, 0.12, loud * 0.7, 'sine', 0.16);
  },
  footstep(near) { this.noise(0.18, 0.1 + 0.4 * near, 300 + 500 * near); },
  scrape() { this.noise(1.2, 0.35, 1800); },
  hiss() { this.noise(0.8, 0.3, 3000); },
  scream() { this.tone(880, 1.2, 0.3, 'sawtooth'); this.tone(660, 1.2, 0.25, 'square', 0.05); },
};

// ── misc ───────────────────────────────────────────────────────────────────

function fmt(v) {
  return typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v)) : '--';
}

$('mode-note').textContent = token ? '' : 'Open the game from the address the server prints, so the page has its key.';
