# Meeting Co-Pilot — Presence Coach

Real-time webcam coaching for posture, gaze, brow tension, and stress — 100% on-device, no data ever leaves your laptop.

## How to run

```bash
cd ~/Documents/GitHub/creative/hackathon-playbook/app
python3 -m http.server 8421
```

Open **http://localhost:8421** in Chrome or Edge (best WebGL/WASM support).

Safari works but may be slower. Firefox works but GPU delegate may fall back to CPU.

## First run

1. Allow camera access when prompted.
2. Wait ~5–10 seconds for models to download (~20 MB, cached after first load).
3. Click **Start Calibration** — sit up straight for 3 seconds to set your baseline.
4. The coaching panel activates immediately after calibration.

## What it tracks

| Signal | What it detects |
|---|---|
| Posture | Head jutting forward relative to your calibration baseline |
| Shoulders | Ear–shoulder gap narrowing (hunching) |
| Brow | Sustained brow furrow (reads as tense/defensive) |
| Smile | Extended neutral expression |
| Gaze | Head turned away from camera |
| Stillness | Excessive movement/fidgeting |

## The wow moment

When posture + brow tension combine for 3+ seconds, the app triggers the **physiological sigh reset**: double inhale through the nose, long exhale through the mouth. Grounded in Balban et al. 2023 (*Cell Reports Medicine*) — the strongest single study for acute stress reduction.

## What it does NOT claim

- It reads **facial actions**, not emotions. "Your brow is furrowed" ≠ "you're angry."
- No hormone effects (power posing is debunked — Ranehill 2015).
- No lasting change from posture alone.
- 100% on-device — nothing is sent anywhere.

## Screen-capture fallback (for the demo)

If live camera has issues on stage, use a pre-recorded screen capture:

**Mac:** QuickTime → File → New Screen Recording → select just the browser window → record a 60-second demo (slouch → cue fires → sigh → sit up → green). Keep the file on the Desktop.

**Windows:** Win + G → Capture → record the browser window.

Show the recording if live camera fails. The demo moment is all you need.

## Research basis

See `../RESEARCH.md` for full citations.
