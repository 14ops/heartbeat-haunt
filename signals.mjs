// Signal sources for Heartbeat Haunt.
//
// Both sources emit the same plain object about twice a second:
//   { source, pulse, pulseConfidence, pulseStable, breathing, talking, blinking,
//     faceOk, hint, ts }
// pulse is beats per minute, breathing is breaths per minute. Either can be null
// while the SDK is still warming up.

import { EventEmitter } from 'node:events';

// ValidationCode values from @smartspectra/node-sdk 3.5 (js/index.d.ts).
export const VALIDATION_HINTS = {
  0: '',
  1: 'No face found. Look at the camera.',
  2: 'More than one face. Play alone for this one.',
  3: 'Move your face to the middle of the frame.',
  4: 'Move a little closer or farther.',
  5: 'Too dark. Turn on a light in front of you.',
  6: 'Too bright behind or in front of you.',
  7: 'Your chest is out of frame, so breathing is off.',
  10: 'Camera is adjusting...',
  11: 'Camera frame rate is too low.',
  12: 'Too much movement. Sit still.',
  13: 'Too close to the camera.',
  14: 'Too far from the camera.',
  15: 'Lower your camera or your face.',
  16: 'Raise your camera or your face.',
  17: 'Face the camera.',
};

// Codes where the face is not usable at all, so the game treats you as "gone".
const FACE_LOST = new Set([1, 2]);

const last = (arr) => (Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Turn one decoded SmartSpectra Metrics message into a game signal (partial). */
export function metricsToSignal(metrics) {
  const out = {};
  const pulse = last(metrics?.cardio?.pulseRate);
  if (pulse && num(pulse.value) !== null && pulse.value > 0) {
    out.pulse = pulse.value;
    out.pulseConfidence = num(pulse.confidence);
    out.pulseStable = Boolean(pulse.stable);
  }
  const breath = last(metrics?.breathing?.rate);
  if (breath && num(breath.value) !== null && breath.value > 0) out.breathing = breath.value;
  const talking = last(metrics?.face?.talking);
  if (talking) out.talking = Boolean(talking.detected);
  const blinking = last(metrics?.face?.blinking);
  if (blinking) out.blinking = Boolean(blinking.detected);
  return out;
}

function baseSignal(source) {
  return {
    source, pulse: null, pulseConfidence: null, pulseStable: false, breathing: null,
    talking: false, blinking: false, faceOk: false, hint: 'Starting the camera...', ts: Date.now(),
  };
}

/** Real signals from the webcam through the Presage SmartSpectra Node SDK. */
export class SmartSpectraSource extends EventEmitter {
  constructor({ apiKey, sdkModule, telemetry = false } = {}) {
    super();
    this.apiKey = apiKey;
    this.sdkModule = sdkModule; // tests pass a fake
    this.telemetry = telemetry;
    this.state = baseSignal('camera');
    this.client = null;
    this.timer = null;
    this.lastPulseAt = 0;
  }

  async start() {
    let mod = this.sdkModule;
    if (!mod) {
      const imported = await import('@smartspectra/node-sdk');
      mod = imported.default ?? imported;
    }
    const metricsWanted = [...mod.cardioMetrics, ...mod.breathingMetrics, ...(mod.faceMetrics ?? [])];
    this.client = new mod.SmartSpectraSDK({
      apiKey: this.apiKey,
      requestedMetrics: metricsWanted,
      enableTelemetry: this.telemetry,
    });
    this.client.on('metrics', (buf) => {
      Object.assign(this.state, metricsToSignal(mod.decodeMetrics(buf)));
      if (this.state.pulse !== null) this.lastPulseAt = Date.now();
    });
    this.client.on('validationStatus', (code) => {
      this.state.hint = VALIDATION_HINTS[code] ?? `Camera check ${code}`;
      this.state.faceOk = !FACE_LOST.has(code);
    });
    this.client.on('error', (code, message, retryable) => {
      this.state.hint = `Camera error: ${message || code}${retryable ? ' (retrying)' : ''}`;
      this.emit('sdkError', { code, message, retryable });
    });
    this.client.useCamera(mod.CameraSelection.default);
    this.client.start();
    this.timer = setInterval(() => this.tick(), 500);
  }

  tick() {
    // A pulse older than 4 seconds is stale: the face is gone or the SDK lost lock.
    if (this.state.pulse !== null && Date.now() - this.lastPulseAt > 4000) this.state.faceOk = false;
    this.state.ts = Date.now();
    this.emit('signal', { ...this.state });
  }

  async stop() {
    clearInterval(this.timer);
    if (this.client) {
      await this.client.stopAsync();
      await this.client.destroy();
      this.client = null;
    }
  }
}

/** Made-up signals for playing and testing without a camera or API key.
 *  The page's keys move the target pulse and toggle talking and face. */
export class SimSource extends EventEmitter {
  constructor({ restPulse = 72, random = Math.random } = {}) {
    super();
    this.random = random;
    this.restPulse = restPulse;
    this.state = { ...baseSignal('sim'), pulse: restPulse, breathing: 14, faceOk: true, hint: '' };
    this.target = restPulse;
    this.timer = null;
  }

  control({ target, talking, faceOk, nudge } = {}) {
    if (typeof nudge === 'number') this.target = clamp(this.target + nudge, 45, 170);
    if (typeof target === 'number') this.target = clamp(target, 45, 170);
    if (typeof talking === 'boolean') this.state.talking = talking;
    if (typeof faceOk === 'boolean') {
      this.state.faceOk = faceOk;
      this.state.hint = faceOk ? '' : VALIDATION_HINTS[1];
    }
  }

  start() {
    this.timer = setInterval(() => this.tick(), 500);
  }

  tick() {
    const p = this.state.pulse;
    this.state.pulse = round1(p + (this.target - p) * 0.25 + (this.random() - 0.5) * 1.6);
    this.state.breathing = round1(clamp(10 + (this.state.pulse - 60) * 0.12 + (this.random() - 0.5), 6, 30));
    this.state.blinking = this.random() < 0.1;
    this.state.pulseConfidence = 90;
    this.state.pulseStable = true;
    this.state.ts = Date.now();
    this.emit('signal', { ...this.state });
  }

  async stop() {
    clearInterval(this.timer);
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round1 = (v) => Math.round(v * 10) / 10;
