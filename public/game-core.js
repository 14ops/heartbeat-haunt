// Heartbeat Haunt game rules. No DOM here, so node --test can run them.
//
// You work the night shift in an empty building. Something walks the hall
// toward your office. It can't see you. It hears you.
//   - Your heart rate above your own resting baseline makes it walk faster.
//   - Talking makes it jump forward.
//   - Leaving the camera's view lets it walk freely.
//   - Slow breathing (under 10 a minute) slows it down.
// When it reaches your door you have a few seconds to hold the flashlight on
// it. The flashlight drains a battery. Survive until 6 AM.

export const CONFIG = {
  calibrateSeconds: 20,
  nightSeconds: 180, // 12 AM to 6 AM, 30 seconds an hour
  hallLength: 5, // rooms between the creature's start and your door
  baseSpeed: 0.035, // rooms per second when you're calm
  stressSpeed: 0.11, // extra rooms per second at full stress
  stressRange: 15, // bpm above baseline that counts as full stress
  talkJump: 0.6, // rooms jumped when it hears you talk
  talkCooldown: 3, // seconds before talking counts again
  awaySpeed: 0.2, // rooms per second while you're off camera
  calmBreathing: 10, // breaths a minute that count as calm
  calmFactor: 0.5, // speed multiplier while calm
  doorGrace: 4, // seconds you have once it's at the door
  lightNeeded: 1.2, // seconds of light that drive it back
  lightDrain: 9, // battery percent per second of light
  pushBackTo: 1, // room it retreats to
};

export function newGame(config = CONFIG) {
  return {
    config,
    phase: 'consent', // consent > calibrate > night > won | lost
    time: 0,
    samples: [],
    baseline: null,
    creature: 0, // 0 = far end of the hall, hallLength = at your door
    atDoorFor: 0,
    lightFor: 0,
    battery: 100,
    lightOn: false,
    talkCooldown: 0,
    stress: 0,
    calm: false,
    away: false,
    pulseLog: [], // [seconds into the night, bpm] for the end screen
    events: [],
  };
}

export function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function startCalibration(game) {
  return { ...game, phase: 'calibrate', time: 0, samples: [] };
}

/** Advance the game by dt seconds. signal is the latest signal from the server.
 *  input: { light: boolean } */
export function step(game, dt, signal, input = {}) {
  const g = { ...game, events: [] };
  const c = g.config;
  if (g.phase === 'calibrate') return calibrate(g, dt, signal);
  if (g.phase !== 'night') return g;

  g.time += dt;
  g.away = !signal?.faceOk;
  const pulse = signal?.pulse ?? null;
  g.stress = pulse === null || g.baseline === null
    ? 0
    : clamp((pulse - g.baseline) / c.stressRange, 0, 1.5);
  g.calm = typeof signal?.breathing === 'number' && signal.breathing < c.calmBreathing && !g.away;
  if (pulse !== null && (!g.pulseLog.length || g.time - g.pulseLog[g.pulseLog.length - 1][0] >= 1)) {
    g.pulseLog = [...g.pulseLog, [round1(g.time), pulse]];
  }

  // Movement.
  let speed = g.away ? c.awaySpeed : c.baseSpeed + c.stressSpeed * g.stress;
  if (g.calm) speed *= c.calmFactor;
  g.talkCooldown = Math.max(0, g.talkCooldown - dt);
  let move = speed * dt;
  if (signal?.talking && g.talkCooldown === 0 && !g.away) {
    move += c.talkJump;
    g.talkCooldown = c.talkCooldown;
    g.events.push('heard-you');
  }
  const before = Math.floor(g.creature);
  g.creature = Math.min(c.hallLength, g.creature + move);
  if (Math.floor(g.creature) > before) g.events.push('footstep');

  // Flashlight.
  g.lightOn = Boolean(input.light) && g.battery > 0;
  if (g.lightOn) g.battery = Math.max(0, g.battery - c.lightDrain * dt);

  // At the door.
  if (g.creature >= c.hallLength) {
    if (g.atDoorFor === 0) g.events.push('at-door');
    g.atDoorFor += dt;
    g.lightFor = g.lightOn ? g.lightFor + dt : 0;
    if (g.lightFor >= c.lightNeeded) {
      g.creature = c.pushBackTo;
      g.atDoorFor = 0;
      g.lightFor = 0;
      g.events.push('scared-off');
    } else if (g.atDoorFor >= c.doorGrace) {
      g.phase = 'lost';
      g.events.push('caught');
      return g;
    }
  } else {
    g.atDoorFor = 0;
    g.lightFor = 0;
  }

  if (g.time >= c.nightSeconds) {
    g.phase = 'won';
    g.events.push('dawn');
  }
  return g;
}

function calibrate(g, dt, signal) {
  g.time += dt;
  if (signal?.faceOk && typeof signal.pulse === 'number') g.samples = [...g.samples, signal.pulse];
  if (g.time >= g.config.calibrateSeconds && g.samples.length >= 5) {
    g.baseline = round1(median(g.samples));
    g.phase = 'night';
    g.time = 0;
    g.events.push('night-starts');
  }
  return g;
}

/** "12 AM" ... "6 AM" for the clock on screen. */
export function clockLabel(game) {
  const hours = Math.min(6, Math.floor((game.time / game.config.nightSeconds) * 6));
  return hours === 0 ? '12 AM' : `${hours} AM`;
}

/** Numbers for the end screen. */
export function nightSummary(game) {
  const bpm = game.pulseLog.map(([, v]) => v);
  return {
    baseline: game.baseline,
    peak: bpm.length ? Math.max(...bpm) : null,
    average: bpm.length ? round1(bpm.reduce((a, b) => a + b, 0) / bpm.length) : null,
    survivedSeconds: round1(game.time),
    reachedHour: clockLabel(game),
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round1 = (v) => Math.round(v * 10) / 10;
