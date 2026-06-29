<div align="center">

# 在场教练 · Presence Co-Pilot

**学校教你「知道什么」，却从不教你「如何在场」。**

*An in-browser, **100% on-device** AI coach for the one skill the AI age can't automate —
being truly present with another human.*

[**▶ Live App**](https://eyhshen.github.io/presence-co-pilot/app/) · [**Project Site**](https://eyhshen.github.io/presence-co-pilot/)

`🚢 Ship it Sunday · #10 Hackathon` &nbsp;·&nbsp; theme: *AI for Personal Growth / education reimagined*

</div>

---

> **面对面沟通，正是 AI 时代最稀缺、最不可替代的一课 —— 我们把它变成一门可以实时反馈、刻意练习的课。**

---

## Why this exists

When machines can write, compute, and answer everything *knowable*, the scarce and irreplaceable
thing left is **one human truly connecting with another**. And yet — more "connected" than ever,
we are *present* less than ever. The most human capacity is quietly atrophying exactly as it becomes
most valuable.

There is a gap between a person's **inner worth** and **how they come across**. Nerves, a collapsed
posture, a darting gaze, a hand over the mouth — these tax the people who are *actually* capable.
They lose interviews, scholarships, jobs, the benefit of the doubt — **not for lack of substance,
but because they couldn't show up as themselves.** The polished and well-coached already have this.
Everyone else is told to "figure it out."

**Presence is a skill, not a gift.** If it's a skill, it can be taught, practiced, and given to
everyone. That's the whole bet — and it's an educational one.

## What it is

A browser-based coach that watches you the way a person across the table would, and gives you **one
glanceable cue** to adjust in real time.

- **Reads** posture · shoulders · brow · gaze · stillness — a single **从容度 (composure)** meter from
  five weighted signals — plus **面部遮挡** (don't block your face).
- **Calibrated to you.** A 30-second two-pose calibration (your *confident* and *nervous* anchors) sets
  your personal baseline — so a naturally relaxed sloucher isn't punished, and your own nerves are.
- **Three modes** — 演讲 / 面试 / 谈判 — each weighting the signals for that moment.
- **Ends with a growth report** — composure trend (first half → second half), a six-signal scorecard,
  what you did well / what to watch next time, and "+X% vs. last session."

## The loop (this is the pedagogy)

**See yourself → one cue → adjust → practice → review.**
Immediate, specific feedback + deliberate practice — the actual mechanism of skill acquisition. You
can't change what you can't see, and "practice in the mirror" fails because you can't watch yourself
*and* be natural at once. This is a judgment-free mirror that hands you agency over how you show up.

## Why it works (the science it stands on)

- **Mirror neurons** — your body is received before your words. Anxiety is read through your posture
  *before a single word is processed*.
- **Amygdala hijack** — under stress, the threat system suppresses the prefrontal cortex; your sharpest
  thinking goes offline. **Regulating the body is the fastest way to bring it back** (Huberman) — e.g. a
  *physiological sigh* pulls you out of panic in ~30s.
- **Chris Voss (*Never Split the Difference*)** — high-stakes conversations are won in *how you show up*;
  the first ~7 seconds are an evolved risk assessment. Delivery carries the content.
- **Facial feedback (Ekman)** — the face is an *input*, not only an output: a furrowed brow raises stress,
  a relaxed one lowers it. That's why brow and smile are signals.

> 我们一直以为：先有自信，才能表现出来。科学告诉我们是**反过来**的 ——
> **先做出那个动作，大脑才跟着进入状态。**

So it isn't about *looking* a certain way for others. It's training you to use bodily signals to
**regulate your own nervous system** — state regulation through the body, adjacent to mental health,
not vanity.

## Use it

**Live:** open the [app](https://eyhshen.github.io/presence-co-pilot/app/) (allow camera), calibrate,
practice, then **End Session** for your report.

**Locally:**
```bash
cd app && python3 -m http.server 8421
# open http://localhost:8421
```

## Built with

- **MediaPipe Tasks Vision** (PoseLandmarker + FaceLandmarker) — runs entirely in the browser, no backend.
- **100% on-device** — camera frames never leave your machine. Nothing is uploaded.

## Honest guardrails

It reads facial and postural *actions*, not emotions. It makes **no** power-posing hormone claims (that
research is debunked). Everything runs locally. Honesty raises credibility — especially with a technical room.

## Where it's going

A **voice layer** (on-device speech: pace, fillers, pauses → a full communication coach) and
**cross-session growth** (weeks of practice, progress visible over time).

---

<div align="center">

*只要你的脸在摄像头前、对方在评判你，它就有用。*

**在场，是可以教的。**

</div>
