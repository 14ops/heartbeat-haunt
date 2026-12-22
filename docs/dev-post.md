---
title: Heartbeat Haunt: a horror game that hears your heart through your webcam
published: false
tags: devchallenge, presagechallenge, gamedev, javascript
---

*This is a submission for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09).*

<!-- Before posting: fill every [BRACKET] and add a screenshot or GIF. -->

## What I Built

Heartbeat Haunt is a night-shift horror game. Something walks the hall toward your office. It can't see you. It hears your heart.

Your webcam reads your pulse and breathing with SmartSpectra. Stay calm and the creature creeps. Let your heart race and it speeds up. Talk and it jumps closer. Leave the camera's view and it walks freely. When it reaches your door, you have four seconds to hold the flashlight on it, and the battery doesn't last.

The scary part is that the game uses your own body against you. The more scared you get, the faster it comes, which makes you more scared. The only way to win is to calm yourself down while something is coming for you.

## Demo

[VIDEO LINK: a full night with the heart rate on screen. Show one moment where your pulse jumps and the creature speeds up.]

[SCREENSHOT OR GIF]

## Code

https://github.com/[YOUR GITHUB]/heartbeat-haunt

## How It Responds to Human Signals

| Signal from SmartSpectra | What it does in the game |
|---|---|
| Pulse rate (`cardio.pulseRate`) | Speed of the creature. It's measured against your own resting rate from a 20-second calibration, so the game is fair whatever your normal heart rate is. Full speed at 15 bpm over your rest. |
| Breathing rate (`breathing.rate`) | Under 10 breaths a minute halves the creature's speed. Slow breathing is how you fight back. |
| Talking (`face.talking`) | It hears you and jumps forward. |
| Validation status | No face found means you "left", and it walks freely. Other codes (too dark, too far) show as hints on screen. |

You also hear your own heartbeat the whole night, played at the rate the camera measures, and the monitor line at the bottom beats with it.

After the night, the end screen shows your heart rate from 12 AM to 6 AM against your resting line, and a breathing guide (in for 4, out for 6) while it shows your heart rate coming back down.

## Prize Categories

Best Game or Interactive Experience.

## Consent and Data Handling

- **Camera consent:** the first screen explains what the camera is for. The camera turns on only after I press "I agree, turn on the camera". It turns off when I stop the server.
- **Storage:** nothing. No video, frames or vitals are written anywhere. Signals live in memory for the current night only.
- **Sharing:** the game server listens on 127.0.0.1 only, and the page needs a random key printed at start, so another website can't read the signals.
- **Retention and deletion:** nothing is kept, so there's nothing to delete. Closing the page or stopping the server drops everything.
- **SDK telemetry:** off by default (`enableTelemetry: false`). The `--telemetry` flag turns it on. Presage's telemetry page says telemetry doesn't include frames or measured vitals.
- **SDK network use:** [check Presage's docs and write what the SDK sends during a measurement session. I couldn't confirm it from the docs.]
- **Optional AI services:** none.
- It's a game, not a medical device.

## Agent Session

I built this with help from Claude, an AI coding agent. [Upload the session with DEV's Agent Sessions uploader and link it here, or describe what the agent did and what you did.]
