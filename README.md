# Heartbeat Haunt

Night shift. Empty building. Something walks the hall toward your office.
It can't see you. **It hears your heart.**

Heartbeat Haunt is a horror game that reads your pulse and breathing from your
webcam with [Presage SmartSpectra](https://github.com/Presage-Security/SmartSpectra).
Built for the DEV Presage SmartSpectra SDK Challenge, Round Two.

## How it plays

1. Sit still for 20 seconds. The game learns your resting heart rate.
2. The night runs from 12 AM to 6 AM (3 minutes).
3. The creature walks toward your door:
   - Your heart rate above your own resting rate makes it faster. Full speed at 15 bpm over.
   - Talking makes it jump forward (SmartSpectra's talking detection).
   - Leaving the camera's view lets it walk freely.
   - Breathing under 10 breaths a minute slows it to half speed.
4. When it reaches your door, hold **Space** (or the button) for 1.2 seconds to drive it back.
   The flashlight drains a battery. Run out and you're on your own.
5. Survive until 6 AM. The end screen shows your heart rate over the night and a breathing
   guide to bring it back down.

You hear your own heartbeat the whole night, played at the rate the camera measures.

## Run it

Node.js 20 or newer. Windows x64, Linux x64/ARM64 (glibc 2.35+) or an Apple Silicon Mac,
with a webcam.

```
npm install
```

Get a SmartSpectra API key at physiology.presagetech.com, then:

Windows PowerShell:

```
$env:SMARTSPECTRA_API_KEY = "your key"
npm start
```

macOS or Linux:

```
SMARTSPECTRA_API_KEY="your key" npm start
```

The game opens in your browser at a local address. Press the button on the first screen to
turn on the camera.

### No camera or key?

```
npm run sim
```

Made-up signals. Up and Down arrows change your "heart rate", T toggles talking, F leaves the
camera, B toggles slow breathing.

## Consent and data

- The camera turns on only after you press "I agree, turn on the camera", and turns off when you
  stop the server (Ctrl+C).
- The game saves nothing: no video, no frames, no vitals. Signals live in memory for the current
  night and are gone when you close the page.
- The server listens on 127.0.0.1 only. The page needs a random key the server prints at start,
  so other sites can't read your signals.
- SmartSpectra telemetry is off (`enableTelemetry: false`). Turn it on with `--telemetry`.
  Presage's [telemetry and privacy page](https://presagetech.com/docs/smartspectra-sdk/telemetry-and-privacy.md)
  says what it sends.
- The SDK authenticates with Presage's servers using your API key. Check Presage's docs for what
  else it sends during measurement.
- This is a game, not a medical device.

## How it works

```
webcam -> @smartspectra/node-sdk (server.mjs, signals.mjs)
       -> pulse, breathing, talking, face check, about twice a second
       -> Server-Sent Events -> browser game (public/game.js)
```

- `signals.mjs`: `SmartSpectraSource` asks the SDK for cardio, breathing and face metrics and turns
  each decoded `Metrics` message into `{ pulse, breathing, talking, faceOk, hint }`. Validation codes
  (no face, too dark, too far) become on-screen hints. A pulse older than 4 seconds counts as "gone".
- `public/game-core.js`: the rules, as plain functions with no DOM. The creature's speed comes from
  your pulse above your own baseline, not a fixed number, so a calm 90 bpm player and a calm 60 bpm
  player get the same game.
- `public/game.js`: canvas drawing, a heartbeat monitor timed to your real pulse, and synthesised
  sound (Web Audio, no audio files).

## Tests

```
npm test
```

## License

No license picked yet for this game's code. The SmartSpectra SDK has its own license.
