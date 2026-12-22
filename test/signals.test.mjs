import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { SimSource, SmartSpectraSource, metricsToSignal } from '../signals.mjs';

test('metricsToSignal reads the newest values', () => {
  const s = metricsToSignal({
    cardio: { pulseRate: [{ value: 70, confidence: 30, stable: false }, { value: 74, confidence: 80, stable: true }] },
    breathing: { rate: [{ value: 13.5, confidence: 60 }] },
    face: { talking: [{ detected: true }], blinking: [{ detected: false }] },
  });
  assert.deepEqual(s, { pulse: 74, pulseConfidence: 80, pulseStable: true, breathing: 13.5,
    talking: true, blinking: false });
});

test('metricsToSignal ignores empty and zero readings', () => {
  assert.deepEqual(metricsToSignal({}), {});
  assert.deepEqual(metricsToSignal({ cardio: { pulseRate: [{ value: 0 }] }, breathing: { rate: [] } }), {});
});

class FakeSDK extends EventEmitter {
  constructor(options) { super(); FakeSDK.last = this; this.options = options; this.started = false; }
  useCamera(sel) { this.camera = sel; return this; }
  start() { this.started = true; }
  async stopAsync() { this.stopped = true; }
  async destroy() { this.destroyed = true; }
}

const fakeModule = {
  SmartSpectraSDK: FakeSDK,
  CameraSelection: { default: { kind: 'default' } },
  cardioMetrics: [1], breathingMetrics: [2], faceMetrics: [3],
  decodeMetrics: (buf) => JSON.parse(buf.toString()),
};

test('SmartSpectraSource wires the SDK with telemetry off and maps events', async () => {
  const src = new SmartSpectraSource({ apiKey: 'k', sdkModule: fakeModule });
  const got = [];
  src.on('signal', (s) => got.push(s));
  await src.start();
  const sdk = FakeSDK.last;
  assert.deepEqual(sdk.options, { apiKey: 'k', requestedMetrics: [1, 2, 3], enableTelemetry: false });
  assert.equal(sdk.camera.kind, 'default');
  assert.ok(sdk.started);

  sdk.emit('validationStatus', 0, 1, '');
  sdk.emit('metrics', Buffer.from(JSON.stringify({ cardio: { pulseRate: [{ value: 81 }] } })), 2);
  src.tick();
  assert.equal(got.at(-1).pulse, 81);
  assert.equal(got.at(-1).faceOk, true);

  sdk.emit('validationStatus', 1, 3, '');
  src.tick();
  assert.equal(got.at(-1).faceOk, false);
  assert.match(got.at(-1).hint, /No face/);
  await src.stop();
  assert.ok(sdk.stopped && sdk.destroyed);
});

test('a stale pulse marks the face as lost', async () => {
  const src = new SmartSpectraSource({ apiKey: 'k', sdkModule: fakeModule });
  await src.start();
  FakeSDK.last.emit('validationStatus', 0, 1, '');
  FakeSDK.last.emit('metrics', Buffer.from(JSON.stringify({ cardio: { pulseRate: [{ value: 70 }] } })), 2);
  src.lastPulseAt = Date.now() - 5000;
  let last;
  src.on('signal', (s) => { last = s; });
  src.tick();
  assert.equal(last.faceOk, false);
  await src.stop();
});

test('SimSource follows the target and the controls', () => {
  const sim = new SimSource({ random: () => 0.5 });
  sim.control({ target: 120, talking: true });
  for (let i = 0; i < 30; i += 1) sim.tick();
  assert.ok(Math.abs(sim.state.pulse - 120) < 1);
  assert.equal(sim.state.talking, true);
  sim.control({ faceOk: false });
  assert.equal(sim.state.faceOk, false);
  sim.control({ nudge: 500 });
  assert.equal(sim.target, 170);
});
