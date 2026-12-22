import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, clockLabel, median, newGame, nightSummary, startCalibration, step } from '../public/game-core.js';

const calm = { faceOk: true, pulse: 70, breathing: 14, talking: false };

function run(game, seconds, signal, input = {}, dt = 0.1) {
  const events = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    game = step(game, dt, signal, input);
    events.push(...game.events);
    if (game.phase === 'won' || game.phase === 'lost') break;
  }
  return { game, events };
}

function night(baseline = 70) {
  return { ...newGame(), phase: 'night', baseline };
}

test('median', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
});

test('calibration sets the baseline from the median pulse, then the night starts', () => {
  let g = startCalibration(newGame());
  let events = [];
  for (let i = 0; i < 25 * 10; i += 1) {
    const pulse = i % 10 === 0 ? 120 : 66; // a few spikes should not move the baseline
    g = step(g, 0.1, { faceOk: true, pulse });
    events.push(...g.events);
    if (g.phase === 'night') break;
  }
  assert.equal(g.phase, 'night');
  assert.equal(g.baseline, 66);
  assert.ok(events.includes('night-starts'));
});

test('calibration waits while the face is lost', () => {
  const { game } = run(startCalibration(newGame()), 30, { faceOk: false, pulse: 70 });
  assert.equal(game.phase, 'calibrate');
});

test('a calm player moves it slowly, a racing heart moves it faster', () => {
  const slow = run(night(), 20, calm).game.creature;
  const fast = run(night(), 20, { ...calm, pulse: 90 }).game.creature;
  assert.ok(slow < 1, `calm moved ${slow}`);
  assert.ok(fast > slow * 3, `racing ${fast} vs calm ${slow}`);
});

test('slow breathing halves the speed', () => {
  const normal = run(night(), 10, calm).game.creature;
  const slowBreath = run(night(), 10, { ...calm, breathing: 8 }).game.creature;
  assert.ok(Math.abs(slowBreath - normal * CONFIG.calmFactor) < 0.01);
});

test('talking makes it jump, with a cooldown', () => {
  const { game, events } = run(night(), 1, { ...calm, talking: true });
  assert.equal(events.filter((e) => e === 'heard-you').length, 1);
  assert.ok(game.creature >= CONFIG.talkJump);
});

test('leaving the camera lets it walk freely', () => {
  const away = run(night(), 10, { ...calm, faceOk: false }).game;
  assert.ok(away.away);
  assert.ok(away.creature >= CONFIG.awaySpeed * 10 - 0.01);
});

test('holding the light at the door scares it back and drains the battery', () => {
  const g = { ...night(), creature: CONFIG.hallLength };
  const { game, events } = run(g, 2, calm, { light: true });
  assert.ok(events.includes('scared-off'));
  assert.equal(Math.floor(game.creature), CONFIG.pushBackTo);
  assert.ok(game.battery < 100);
});

test('no light at the door loses the night', () => {
  const g = { ...night(), creature: CONFIG.hallLength };
  const { game, events } = run(g, CONFIG.doorGrace + 1, calm);
  assert.equal(game.phase, 'lost');
  assert.ok(events.includes('caught'));
});

test('an empty battery means no light', () => {
  const g = { ...night(), creature: CONFIG.hallLength, battery: 0 };
  const { game } = run(g, CONFIG.doorGrace + 1, calm, { light: true });
  assert.equal(game.phase, 'lost');
});

test('surviving to 6 AM wins, and the summary uses the pulse log', () => {
  const g = night(70);
  const { game } = run(g, CONFIG.nightSeconds + 1, { ...calm, pulse: 64, breathing: 8 }, {}, 0.5);
  assert.equal(game.phase, 'won');
  assert.equal(clockLabel(game), '6 AM');
  const s = nightSummary(game);
  assert.equal(s.baseline, 70);
  assert.equal(s.peak, 64);
  assert.ok(game.pulseLog.length > 100);
});

test('the clock runs 12 AM to 6 AM', () => {
  assert.equal(clockLabel({ ...night(), time: 0 }), '12 AM');
  assert.equal(clockLabel({ ...night(), time: 30 }), '1 AM');
  assert.equal(clockLabel({ ...night(), time: 179 }), '5 AM');
});
