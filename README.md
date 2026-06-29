# 在场教练 · Presence Co-Pilot

An in-browser, **100% on-device** AI coach for face-to-face communication. It reads your
posture, shoulders, brow, gaze, stillness, and face-occlusion in real time and gives one
glanceable cue — helping you show up with presence in interviews, pitches, defenses, and
other high-stakes conversations.

**Live site:** https://eyhshen.github.io/presence-co-pilot/
**Live app (demo):** https://eyhshen.github.io/presence-co-pilot/app/

## Why
In the AI age, the scarce, irreplaceable, un-taught skill is being truly *present* with
another human. This turns presence into a practiceable skill — immediate feedback now, a
growth report at the end.

## Run locally
```bash
cd app && python3 -m http.server 8421
# open http://localhost:8421
```
Calibrate (sit back, two poses) → practice → **End Session** for your report.

## Tech
- MediaPipe Tasks Vision (Pose + Face Landmarker) — runs in the browser, no backend.
- 100% on-device: camera frames never leave your device.
