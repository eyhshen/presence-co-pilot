// Meeting Co-Pilot — Presence Coach
// MediaPipe Pose + Face Landmarker, in-browser, no backend.
// Rubric grounded in: Nair 2015 (posture), Balban 2023 (sigh), Kreysa 2016 (gaze),
// facial-action perception literature, Ericsson 1993 (deliberate practice).

import {
  PoseLandmarker,
  FaceLandmarker,
  FilesetResolver,
} from "./vendor/vision_bundle.mjs";

// ── DOM refs ──────────────────────────────────────────────────────────────────
const loadingEl      = document.getElementById("loading");
const webcamEl       = document.getElementById("webcam");
const canvasEl       = document.getElementById("overlay-canvas");
const ctx            = canvasEl.getContext("2d");
const calibOverlay   = document.getElementById("calibration-overlay");
const calibBtn       = document.getElementById("calibration-btn");
const calibBar       = document.getElementById("calibration-bar");
const calibTitle     = document.getElementById("calib-title");
const calibDesc      = document.getElementById("calib-desc");
const calibPhase     = document.getElementById("calib-phase-badge");
const calibBarWrap   = document.getElementById("calibration-bar-wrap");
const calibFrameWarn = document.getElementById("calib-framing-warn");
const cueIcon        = document.getElementById("cue-icon");
const statusDot      = document.getElementById("status-dot");
const statusLabel    = document.getElementById("status-label");
const activeCue      = document.getElementById("active-cue");
const cueLabel       = document.getElementById("cue-label");
const cueText        = document.getElementById("cue-text");
const cueSource      = document.getElementById("cue-source");
const sighCard       = document.getElementById("sigh-card");
const recalibrateBtn = document.getElementById("recalibrate-btn");
const sessionTimeEl  = document.getElementById("session-time");
const statUpright    = document.getElementById("stat-upright");
const statCues       = document.getElementById("stat-cues");
const statSpikes     = document.getElementById("stat-spikes");
const errorMsg       = document.getElementById("error-msg");
const questionnaireEl  = document.getElementById("questionnaire");
const petChar         = document.getElementById("pet-char");
const petBubble       = document.getElementById("pet-bubble");
const composurePct    = document.getElementById("composure-pct");
const composureFill   = document.getElementById("composure-fill");
const composureNeedle = document.getElementById("composure-needle");
const statComposureEl = document.getElementById("stat-composure");
const startSessionBtn = document.getElementById("start-session-btn");
const endSessionBtn   = document.getElementById("end-session-btn");
const sessionSummaryEl = document.getElementById("session-summary");
const summaryTitleEl  = document.getElementById("summary-title");
const summaryModeEl   = document.getElementById("summary-mode-badge");
const summaryStatsEl  = document.getElementById("summary-stats");
const summaryTakeawaysEl = document.getElementById("summary-takeaways");
const summaryStreakEl = document.getElementById("summary-streak");
const summaryEncourageEl = document.getElementById("summary-encouragement");
document.getElementById("summary-close-btn").addEventListener("click", () => sessionSummaryEl.classList.add("hidden"));
document.getElementById("summary-recalib-btn").addEventListener("click", () => { sessionSummaryEl.classList.add("hidden"); resetCalib(); });

const bars = {
  posture:   { bar: document.getElementById("bar-posture"),   val: document.getElementById("val-posture") },
  shoulders: { bar: document.getElementById("bar-shoulders"), val: document.getElementById("val-shoulders") },
  brow:      { bar: document.getElementById("bar-brow"),      val: document.getElementById("val-brow") },
  smile:     { bar: document.getElementById("bar-smile"),     val: document.getElementById("val-smile") },
  gaze:      { bar: document.getElementById("bar-gaze"),      val: document.getElementById("val-gaze") },
  fidget:    { bar: document.getElementById("bar-fidget"),    val: document.getElementById("val-fidget") },
  face:      { bar: document.getElementById("bar-face"),      val: document.getElementById("val-face") },
};

// ── Constants ─────────────────────────────────────────────────────────────────
const CALIB_DURATION_MS  = 3000;
const OBSERVE_MS         = 10000; // signal must hold 10s before cue fires (observation window)
const BROW_OBSERVE_MS    = 6000;  // brow fires at 6s (briefer to sustain)
const CUE_COOLDOWN_MS    = 18000; // min 18s between different cues (no nagging)
const FACE_OBSERVE_MS    = 400;   // face-blocked fires fast — it's obvious and instantly correctable
const FACE_CUE_COOLDOWN_MS = 3500; // urgent face cue's self-cooldown (re-spam guard on rapid cover/uncover)
const EMA_ALPHA          = 0.12;
const DOM_UPDATE_INTERVAL = 200;
const LM = { NOSE: 0, LEFT_EAR: 7, RIGHT_EAR: 8, LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13, RIGHT_ELBOW: 14, LEFT_WRIST: 15, RIGHT_WRIST: 16,
  LEFT_PINKY: 17, RIGHT_PINKY: 18, LEFT_INDEX: 19, RIGHT_INDEX: 20, LEFT_THUMB: 21, RIGHT_THUMB: 22 };

// ── State ─────────────────────────────────────────────────────────────────────
let poseLandmarker = null;
let faceLandmarker = null;
let calibrated  = false;
let calibrating   = false;
let calibStep     = 0;   // 0=waiting, 1=capturing confident, 2=capturing nervous
let calibStart    = 0;
let calibFramedMs = 0;   // framed-only elapsed time — pauses when shoulders not visible
let calibPrevTs   = 0;   // last frame timestamp for dt calc during calibration

// Two-state per-user anchors — captured during calibration
const confidentAnchor = { headForwardAngle: 10, earShoulderGap: 0.2, browDown: 0.02, headYaw: 0.1, fidget: 0.002 };
const nervousAnchor   = { headForwardAngle: 20, earShoulderGap: 0.1, browDown: 0.07, headYaw: 0.28, fidget: 0.008 };
const calibSamplesA = { headForwardAngle: [], earShoulderGap: [], browDown: [], headYaw: [], fidget: [] };
const calibSamplesB = { headForwardAngle: [], earShoulderGap: [], browDown: [], headYaw: [], fidget: [] };

// Sustained-state timers (ms): increment while bad, decay at 2× speed when good
const sustained = { posture: 0, shoulders: 0, brow: 0, smile: 0, gaze: 0, fidget: 0, face: 0, tension: 0, nervous: 0 };

// EMA-smoothed values for stable bar display and composure meter
const ema = { posture: 0, shoulders: 0, brow: 0, smile: 0, gaze: 0, fidget: 0, face: 0 };
let composureScore = 0.7; // 0 = nervous, 1 = confident/composed — EMA smoothed

let sessionStart     = null;
let sessionActive    = false;
let sessionMetrics   = null;
let petBubbleUntil   = 0;  // hide pet bubble after this time
let lastPetState     = "";
let goodPostureFrames = 0;
let totalFrames      = 0;
let cueCount         = 0;
let spikeCount       = 0;
let lastActiveCueKey = null;
let cueCooldownUntil = 0;
let faceCueCooldownUntil = 0;   // urgent face cue self-cooldown (task #3)
let prevPoseLandmarks = null;
let lastVideoTime    = -1;
let lastFrameTs      = 0;
let lastDomUpdate    = 0;
let debugMode        = false;
let lastRawSignals   = {};
let faceDetected     = false;

// ── Scenario cue sets ─────────────────────────────────────────────────────────
// Cues use observational phrasing: "You've been X — try Y." Signals must hold
// OBSERVE_MS before any cue fires; CUE_COOLDOWN_MS enforces min gap between cues.
const SCENARIOS = {
  presentation: {
    label: "演讲",
    rules: [
      {
        key: "tension",
        condition: (s) => s.posture > OBSERVE_MS && s.brow > BROW_OBSERVE_MS,
        cue: "你有点紧绷了是吧，嘿嘿，我看出来了，做一个生理叹息呗。",
        source: "Balban et al., 2023 (Cell Reports Medicine)",
        severity: "alert",
        isSigh: true,
        icon: "🫁",
      },
      {
        key: "nervous",
        condition: (s) => s.nervous > OBSERVE_MS,
        cue: "多个紧张信号同时出现 — 现在做一次生理叹息。两段吸气,长呼气。然后站稳你的位置。",
        source: "Balban et al., 2023",
        severity: "alert",
        isSigh: true,
        icon: "🫁",
      },
      {
        key: "face",
        condition: (s) => s.face > FACE_OBSERVE_MS,
        cue: "你这么好看，挡住脸干啥呢",
        source: "Ekman & Friesen, 1972 (Journal of Communication)",
        severity: "warn",
        icon: "🤚",
        urgent: true,
      },
      {
        key: "posture",
        condition: (s) => s.posture > OBSERVE_MS,
        cue: "挺起来！！！！驼背啦",
        source: "Nair et al., 2015 (Health Psychology)",
        severity: "warn",
        icon: "↑",
      },
      {
        key: "brow",
        condition: (s) => s.brow > BROW_OBSERVE_MS,
        cue: "松～～～开你的眉头",
        source: "面部动作感知研究",
        severity: "warn",
        icon: "〰",
      },
      {
        key: "shoulders",
        condition: (s) => s.shoulders > OBSERVE_MS,
        cue: "挺胸抬头你就能赢！！",
        source: "Nair et al., 2015",
        severity: "warn",
        icon: "↔",
      },
      {
        key: "smile",
        condition: (s) => s.smile > OBSERVE_MS * 2,
        cue: "你笑起来真可爱，多笑笑行不行",
        source: "Frontiers in Medicine, 2025",
        severity: "warn",
        icon: "☺",
      },
      {
        key: "gaze",
        condition: (s) => gazeTarget === "camera" && s.gaze > OBSERVE_MS,
        cue: "喂喂喂，看观众，眼神别飘。",
        source: "Kreysa et al., 2016 (PLoS ONE)",
        severity: "warn",
        icon: "👁",
      },
      // 演讲时肢体移动是表现力,不算小动作。只有综合紧张才捕捉恐慌级别的动作。
      // gazeTarget==='room' 时目光离开镜头是正确的,绝不扣分。
    ],
  },

  interview: {
    label: "面试",
    rules: [
      {
        key: "tension",
        condition: (s) => s.posture > OBSERVE_MS && s.brow > BROW_OBSERVE_MS,
        cue: "感觉有些紧绷 — 生理叹息:两段短吸气,再长长呼出。然后重新聚焦。",
        source: "Balban et al., 2023 (Cell Reports Medicine)",
        severity: "alert",
        isSigh: true,
        icon: "🫁",
      },
      {
        key: "nervous",
        condition: (s) => s.nervous > OBSERVE_MS,
        cue: "多个紧张信号 — 现在做一次生理叹息。两段吸气,长呼气。然后坐直,继续。",
        source: "Balban et al., 2023; Nair et al., 2015",
        severity: "alert",
        isSigh: true,
        icon: "🫁",
      },
      {
        key: "face",
        condition: (s) => s.face > FACE_OBSERVE_MS,
        cue: "别遮住脸 —— 让对方看清你。",
        source: "Ekman & Friesen, 1972 (Journal of Communication)",
        severity: "warn",
        icon: "🤚",
        urgent: true,
      },
      {
        key: "posture",
        condition: (s) => s.posture > OBSERVE_MS,
        cue: "挺直你的背。你属于这间屋子 — 坐直读起来是自信和可信,是你该有的样子。",
        source: "Nair et al., 2015 (Health Psychology)",
        severity: "warn",
        icon: "↑",
      },
      {
        key: "shoulders",
        condition: (s) => s.shoulders > OBSERVE_MS,
        cue: "打开胸膛 — 肩膀收起来读起来是紧张或者防御,不是你想传递的信号。",
        source: "Nair et al., 2015",
        severity: "warn",
        icon: "↔",
      },
      {
        key: "brow",
        condition: (s) => s.brow > BROW_OBSERVE_MS,
        cue: "松开眉头 — 皱眉读起来是压力,不是专注。让你的脸放松下来。",
        source: "面部动作感知研究",
        severity: "warn",
        icon: "〰",
      },
      {
        key: "gaze",
        condition: (s) => s.gaze > OBSERVE_MS,
        cue: "把眼神稳住 — 在说重点时保持眼神接触。打破目光会削弱你的表达力。",
        source: "Kreysa et al., 2016 (PLoS ONE)",
        severity: "warn",
        icon: "👁",
      },
      {
        key: "smile",
        condition: (s) => s.smile > OBSERVE_MS * 2.5,
        cue: "让真诚的微笑流露出来 — 温暖的笑读起来是自信和热情,不是刻意讨好。",
        source: "Frontiers in Medicine, 2025",
        severity: "warn",
        icon: "☺",
      },
      {
        key: "fidget",
        condition: (s) => s.fidget > OBSERVE_MS,
        cue: "稳住 — 减少小动作。从容的安定感读起来就是掌控力。",
        source: "非言语沟通研究",
        severity: "warn",
        icon: "✊",
      },
    ],
  },

  negotiation: {
    label: "谈判",
    rules: [
      {
        key: "tension",
        condition: (s) => s.posture > OBSERVE_MS && s.brow > BROW_OBSERVE_MS,
        cue: "感觉有些紧绷 — 生理叹息:两段短吸气,长呼气。然后稳住你的立场。",
        source: "Balban et al., 2023 (Cell Reports Medicine)",
        severity: "alert",
        isSigh: true,
        icon: "🫁",
      },
      {
        key: "nervous",
        condition: (s) => s.nervous > OBSERVE_MS,
        cue: "多个紧张信号 — 现在做一次生理叹息。两段吸气,长呼气。然后守住你的位置。",
        source: "Balban et al., 2023",
        severity: "alert",
        isSigh: true,
        icon: "🫁",
      },
      {
        key: "face",
        condition: (s) => s.face > FACE_OBSERVE_MS,
        cue: "别遮住脸 —— 让对方看清你。",
        source: "Ekman & Friesen, 1972 (Journal of Communication)",
        severity: "warn",
        icon: "🤚",
        urgent: true,
      },
      {
        key: "posture",
        condition: (s) => s.posture > OBSERVE_MS,
        cue: "坐直,保持投入 — 挺拔的姿态传递承诺感和权威感。",
        source: "Nair et al., 2015 (Health Psychology)",
        severity: "warn",
        icon: "↑",
      },
      {
        key: "shoulders",
        condition: (s) => s.shoulders > OBSERVE_MS,
        cue: "打开胸膛 — 肩膀内缩读起来是防御或示弱,不是你想要的信号。",
        source: "Nair et al., 2015",
        severity: "warn",
        icon: "↔",
      },
      {
        key: "brow",
        condition: (s) => s.brow > BROW_OBSERVE_MS,
        cue: "松开眉头 — 保持中性的脸,不透露任何底牌。从容比紧张更有力量。",
        source: "面部动作感知研究",
        severity: "warn",
        icon: "〰",
      },
      {
        key: "smile",
        condition: (s) => s.smile > OBSERVE_MS * 2,
        cue: "一个轻微的中性微笑不代表妥协,但能缓和气氛、建立连接。",
        source: "面部动作感知研究",
        severity: "warn",
        icon: "☺",
      },
      {
        key: "gaze",
        condition: (s) => gazeTarget === "camera" && s.gaze > OBSERVE_MS,
        cue: "稳住眼神 — 稳定的目光建立信任。带回你的视线(冲突时不要死盯)。",
        source: "Kreysa et al., 2016; Chen et al., 2013",
        severity: "warn",
        icon: "👁",
      },
      // 目光提示只在 gazeTarget==='camera' 时触发;现场谈判时视线移开是正常的。

      {
        key: "fidget",
        condition: (s) => s.fidget > OBSERVE_MS,
        cue: "稳住 — 保持安静的从容。沉默是力量,不要急着填满它。",
        source: "非言语沟通研究",
        severity: "warn",
        icon: "✊",
      },
    ],
  },
};

// Active scenario and its rules (presentation is default for demo)
let currentMode = "presentation";
let gazeTarget  = "camera"; // 'camera' = penalize looking away; 'room' = audience is in person
let CUE_RULES = SCENARIOS[currentMode].rules;

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  try {
    const vision = await FilesetResolver.forVisionTasks("./vendor/wasm");

    [poseLandmarker, faceLandmarker] = await Promise.all([
      PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "./vendor/models/pose_landmarker_lite.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      }),
      FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "./vendor/models/face_landmarker.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numFaces: 1,
        minFaceDetectionConfidence: 0.3,  // lower: close-up faces need more tolerance
        minFacePresenceConfidence: 0.3,
        minTrackingConfidence: 0.3,
        outputFaceBlendshapes: true,
      }),
    ]);

    await startCamera();
    loadingEl.classList.add("hidden");
    questionnaireEl.classList.remove("hidden"); // show questionnaire after models load
  } catch (err) {
    showError("Failed to load presence models: " + err.message);
  }
}

async function startCamera() {
  return new Promise((resolve, reject) => {
    navigator.mediaDevices.getUserMedia({
      video: { width: 1280, height: 720, facingMode: "user" },
      audio: false,
    }).then(stream => {
      webcamEl.srcObject = stream;
      webcamEl.addEventListener("loadeddata", () => {
        canvasEl.width  = webcamEl.videoWidth;
        canvasEl.height = webcamEl.videoHeight;
        requestAnimationFrame(processFrame);
        resolve();
      }, { once: true });
    }).catch(() => {
      reject(new Error("Camera access denied. Please allow camera and reload."));
    });
  });
}

// ── Calibration ───────────────────────────────────────────────────────────────
function shouldersFramed(pose) {
  if (!pose) return false;
  const ls = pose[LM.LEFT_SHOULDER], rs = pose[LM.RIGHT_SHOULDER];
  if (!ls || !rs) return false;
  // Visibility can be undefined for these landmarks in this build — match
  // drawSkeleton() (only reject when visibility is *defined* and low), otherwise
  // `?? 0` treats undefined as 0 and the gate blocks forever.
  const lsOk = ls.visibility === undefined || ls.visibility > 0.3;
  const rsOk = rs.visibility === undefined || rs.visibility > 0.3;
  // At laptop distance shoulders sit low in frame; only reject if a shoulder is
  // essentially off the bottom edge (was 0.85 — too tight, blocked normal seating).
  return lsOk && rsOk && (ls.y < 0.98) && (rs.y < 0.98);
}

function showCalibStep(step) {
  calibStep = step;
  calibBar.style.width = "0%";

  if (step === 0) {
    calibPhase.textContent = "";
    calibTitle.textContent = "Quick Calibration";
    calibDesc.innerHTML    = "Two poses · 3 seconds each.<br>Sit back so your shoulders are visible.";
    calibBarWrap.classList.add("hidden");
    calibBtn.classList.remove("hidden");
    calibBtn.disabled    = false;
    calibBtn.textContent = "Start Calibration";
    calibrating = false;

  } else if (step === 1) {
    // Recording confident pose — user already clicked "Start"
    calibPhase.textContent = "Step 1 of 2 — capturing…";
    calibTitle.textContent = "Sit confidently";
    calibDesc.textContent  = "Good posture, relaxed face, eyes forward. Hold still.";
    calibBarWrap.classList.remove("hidden");
    calibBtn.classList.add("hidden");
    calibStart    = performance.now();
    calibFramedMs = 0;
    calibPrevTs   = 0;
    calibrating   = true;
    for (const k of Object.keys(calibSamplesA)) calibSamplesA[k].length = 0;

  } else if (step === 1.5) {
    // Transition — confident done, waiting for user to get into nervous pose
    calibPhase.textContent = "Step 1 ✓  →  Step 2 of 2";
    calibTitle.textContent = "Now prepare your nervous pose";
    calibDesc.textContent  = "Hunch a little, furrow your brow, let yourself fidget. Click when you're ready.";
    calibBarWrap.classList.add("hidden");
    calibBtn.classList.remove("hidden");
    calibBtn.disabled    = false;
    calibBtn.textContent = "Capture nervous pose →";
    calibrating = false;

  } else if (step === 2) {
    // Recording nervous pose — user just clicked "Capture nervous pose"
    calibPhase.textContent = "Step 2 of 2 — capturing…";
    calibTitle.textContent = "Look nervous — hold it";
    calibDesc.textContent  = "Hunch, furrow, fidget. 3 seconds.";
    calibBarWrap.classList.remove("hidden");
    calibBtn.classList.add("hidden");
    calibStart    = performance.now();
    calibFramedMs = 0;
    calibPrevTs   = 0;
    calibrating   = true;
    for (const k of Object.keys(calibSamplesB)) calibSamplesB[k].length = 0;
  }
}

calibBtn.addEventListener("click", () => {
  if (calibStep === 0)   showCalibStep(1);    // intro → confident capture
  if (calibStep === 1.5) showCalibStep(2);    // transition → nervous capture
});

function resetCalib() {
  calibrated  = false;
  calibrating = false;
  showCalibStep(0);
  calibFrameWarn.classList.add("hidden");
  calibOverlay.classList.remove("hidden");
  Object.keys(sustained).forEach(k => { sustained[k] = 0; });
  composureScore = 0.7;
  goodPostureFrames = 0;
  totalFrames = 0;
  cueCount = 0;
  spikeCount = 0;
  lastActiveCueKey = null;
  cueCooldownUntil = 0;
  composurePct.textContent = "Calibrate to start";
  composureFill.style.clipPath = "inset(0 100% 0 0)";
  composureNeedle.style.left = "50%";
  showGoodState();
}

recalibrateBtn.addEventListener("click", resetCalib);

function computeBrowEyeGap(faceLandmarks) {
  if (!faceLandmarks) return null;
  const lb = faceLandmarks[107], le = faceLandmarks[159];
  const rb = faceLandmarks[336], re = faceLandmarks[386];
  if (!lb || !le || !rb || !re) return null;
  return ((Math.abs(lb.y - le.y) + Math.abs(rb.y - re.y)) / 2);
}

function collectCalibration(pose, blendshapes, faceLandmarks) {
  const now    = performance.now();
  const framed = shouldersFramed(pose);

  // Only advance the calibration timer when shoulders are in frame — pause when not
  if (framed && calibPrevTs > 0) {
    calibFramedMs += now - calibPrevTs;
  }
  calibPrevTs = now;

  calibBar.style.width = Math.min(100, (calibFramedMs / CALIB_DURATION_MS) * 100) + "%";

  // Show framing warning and an explicit bar indicator when paused
  const paused = !framed && (calibStep === 1 || calibStep === 2);
  calibFrameWarn.classList.toggle("hidden", !paused);

  // Collect raw signal values for current step
  const target = calibStep === 1 ? calibSamplesA : calibSamplesB;

  if (pose) {
    const pv = computePoseSignals(pose);
    if (pv && framed) {
      target.headForwardAngle.push(pv.headForwardAngle);
      target.earShoulderGap.push(pv.earShoulderGap);
    }
  }

  // Brow: geometric gap as raw value (not delta), same formula as analyze()
  const browDownAvg = (getBS(blendshapes, "browDownLeft") + getBS(blendshapes, "browDownRight")) / 2;
  const browInnerUp = getBS(blendshapes, "browInnerUp");
  const blendBrow   = Math.max(browDownAvg, browInnerUp * 0.85);
  const beg = computeBrowEyeGap(faceLandmarks);
  // Use blendshape as raw brow signal during calibration (geom needs its own baseline)
  target.browDown.push(blendBrow);

  if (faceLandmarks) {
    target.headYaw.push(computeHeadYaw(faceLandmarks));
  }

  if (prevPoseLandmarks && pose) {
    target.fidget.push(computeFidget(pose));
  }

  if (calibFramedMs < CALIB_DURATION_MS) return;

  const avg = (arr) => arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  if (calibStep === 1) {
    // Commit confident anchor, then pause for user to get into nervous pose
    confidentAnchor.headForwardAngle = avg(calibSamplesA.headForwardAngle) ?? confidentAnchor.headForwardAngle;
    confidentAnchor.earShoulderGap   = avg(calibSamplesA.earShoulderGap)   ?? confidentAnchor.earShoulderGap;
    confidentAnchor.browDown         = avg(calibSamplesA.browDown)         ?? confidentAnchor.browDown;
    confidentAnchor.headYaw          = avg(calibSamplesA.headYaw)          ?? confidentAnchor.headYaw;
    confidentAnchor.fidget           = avg(calibSamplesA.fidget)           ?? confidentAnchor.fidget;
    // Show transition screen — user must click before nervous capture starts
    showCalibStep(1.5);
  } else if (calibStep === 2) {
    // Commit nervous anchor
    nervousAnchor.headForwardAngle = avg(calibSamplesB.headForwardAngle) ?? nervousAnchor.headForwardAngle;
    nervousAnchor.earShoulderGap   = avg(calibSamplesB.earShoulderGap)   ?? nervousAnchor.earShoulderGap;
    nervousAnchor.browDown         = avg(calibSamplesB.browDown)         ?? nervousAnchor.browDown;
    nervousAnchor.headYaw          = avg(calibSamplesB.headYaw)          ?? nervousAnchor.headYaw;
    nervousAnchor.fidget           = avg(calibSamplesB.fidget)           ?? nervousAnchor.fidget;

    calibrating = false;
    calibrated  = true;
    calibStep   = 0;
    calibFrameWarn.classList.add("hidden");
    sessionStart = performance.now();
    calibOverlay.classList.add("hidden");
    startSessionBtn.disabled = false;
    showGoodState();
  }
}

// Normalize a live signal value relative to per-user anchors: 0 = confident, 1 = nervous
function normalizeSignal(current, confident, nervous) {
  const delta = nervous - confident;
  if (Math.abs(delta) < 0.0005) return 0.5; // anchors indistinguishable — neutral
  return Math.max(0, Math.min(1, (current - confident) / delta));
}

// ── Frame loop ────────────────────────────────────────────────────────────────
function processFrame(rafTs) {
  // Always re-queue first — even if this frame throws, the loop continues
  requestAnimationFrame(processFrame);

  // Bail out if models haven't loaded yet
  if (!poseLandmarker || !faceLandmarker) return;

  // Guard: sync canvas to video intrinsic size whenever it changes
  if (webcamEl.videoWidth > 0 && (canvasEl.width !== webcamEl.videoWidth || canvasEl.height !== webcamEl.videoHeight)) {
    canvasEl.width  = webcamEl.videoWidth;
    canvasEl.height = webcamEl.videoHeight;
  }

  if (webcamEl.readyState < 2 || webcamEl.currentTime === lastVideoTime) return;
  lastVideoTime = webcamEl.currentTime;

  try {
    const now = performance.now();
    const dt = lastFrameTs > 0 ? Math.min(now - lastFrameTs, 200) : 33;
    lastFrameTs = now;

    const poseResult = poseLandmarker.detectForVideo(webcamEl, now);
    const faceResult = faceLandmarker.detectForVideo(webcamEl, now);

    const pose          = poseResult.landmarks?.[0] ?? null;
    const blendshapes   = faceResult.faceBlendshapes?.[0]?.categories ?? null;
    const faceLandmarks = faceResult.faceLandmarks?.[0] ?? null;
    faceDetected = faceLandmarks !== null;

    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    if (pose) drawSkeleton(pose, faceLandmarks);

    if (calibrating) {
      collectCalibration(pose, blendshapes, faceLandmarks);
    } else if (calibrated) {
      analyze(pose, blendshapes, faceLandmarks, dt);
      updateStats();
    }
  } catch (err) {
    console.error("[Co-Pilot frame error]", err);
    showError("Frame error: " + err.message + " — check console (F12)");
  }
}

// ── Signal computation ────────────────────────────────────────────────────────
function computePoseSignals(pose) {
  const le = pose[LM.LEFT_EAR], re = pose[LM.RIGHT_EAR];
  const ls = pose[LM.LEFT_SHOULDER], rs = pose[LM.RIGHT_SHOULDER];
  if (!le || !re || !ls || !rs) return null;

  const earX = (le.x + re.x) / 2, earY = (le.y + re.y) / 2;
  const shX  = (ls.x + rs.x) / 2, shY  = (ls.y + rs.y) / 2;

  // Head-forward angle vs vertical (positive = head jutting forward)
  const dy = shY - earY;
  const dx = earX - shX;
  const headForwardAngle = Math.abs(dy) > 0.01 ? Math.atan2(Math.abs(dx), dy) * (180 / Math.PI) : 0;

  // Vertical ear-to-shoulder gap: shrinks when hunching
  const earShoulderGap = Math.max(0, shY - earY);

  return { headForwardAngle, earShoulderGap };
}

function getBS(blendshapes, name) {
  if (!blendshapes) return 0;
  const b = blendshapes.find(b => b.categoryName === name);
  return b ? b.score : 0;
}

function computeHeadYaw(faceLandmarks) {
  // Nose tip (4) vs left (234) / right (454) cheek midpoint
  if (!faceLandmarks) return 0;
  const nose = faceLandmarks[4], lc = faceLandmarks[234], rc = faceLandmarks[454];
  if (!nose || !lc || !rc) return 0;
  const faceWidth = Math.abs(rc.x - lc.x);
  if (faceWidth < 0.01) return 0;
  return Math.abs(nose.x - (lc.x + rc.x) / 2) / (faceWidth * 0.5);
}


function computeFidget(pose) {
  if (!prevPoseLandmarks || !pose) return 0;
  let total = 0;
  const idxs = [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_EAR, LM.RIGHT_EAR, LM.NOSE];
  for (const i of idxs) {
    const p = prevPoseLandmarks[i], c = pose[i];
    if (p && c) total += Math.sqrt((c.x - p.x) ** 2 + (c.y - p.y) ** 2);
  }
  return total / idxs.length;
}

// ── Analysis engine ───────────────────────────────────────────────────────────
function analyze(pose, blendshapes, faceLandmarks, dt) {
  const pv = pose ? computePoseSignals(pose) : null;
  const framed = shouldersFramed(pose);

  const headForwardAngle = pv ? pv.headForwardAngle : confidentAnchor.headForwardAngle;
  const earShoulderGap   = pv ? pv.earShoulderGap   : confidentAnchor.earShoulderGap;
  const headForwardDelta = pv && framed ? Math.max(0, pv.headForwardAngle - confidentAnchor.headForwardAngle - 5) : 0;
  const earGapRatio      = pv && framed ? Math.max(0, 1 - pv.earShoulderGap / (confidentAnchor.earShoulderGap + 0.001)) : 0;

  const browDownAvg = (getBS(blendshapes, "browDownLeft") + getBS(blendshapes, "browDownRight")) / 2;
  const browInnerUp = getBS(blendshapes, "browInnerUp");
  const browDown    = Math.max(browDownAvg, browInnerUp * 0.85);
  const smile       = (getBS(blendshapes, "mouthSmileLeft") + getBS(blendshapes, "mouthSmileRight")) / 2;
  const headYaw     = computeHeadYaw(faceLandmarks);
  const fidget      = computeFidget(pose);

  prevPoseLandmarks = pose ? pose.slice() : prevPoseLandmarks;

  // Per-user composure score: normalize each signal between its confident and nervous anchors
  // 0 = at confident anchor (composed), 1 = at nervous anchor (nervous)
  const normBrow    = normalizeSignal(browDown,         confidentAnchor.browDown,         nervousAnchor.browDown);
  const normGaze    = normalizeSignal(headYaw,          confidentAnchor.headYaw,          nervousAnchor.headYaw);
  const normFidget  = normalizeSignal(fidget,           confidentAnchor.fidget,           nervousAnchor.fidget);
  const normPosture = framed ? normalizeSignal(headForwardAngle, confidentAnchor.headForwardAngle, nervousAnchor.headForwardAngle) : 0.5;
  const normShouldr = framed ? normalizeSignal(earShoulderGap,   confidentAnchor.earShoulderGap,   nervousAnchor.earShoulderGap)   : 0.5;

  // Weighted nervousness score (0 = composed, 1 = nervous); composure = 1 - this
  // gazeTarget drives composure weights: 'camera' means yaw matters; 'room' = audience is in person
  // so looking away from camera is correct — gaze weight drops to near-zero.
  const cameraGaze = gazeTarget === "camera";
  const w = framed
    ? (cameraGaze
        ? { brow: 0.30, gaze: 0.20, fidget: 0.10, posture: 0.25, shoulder: 0.15 }
        : { brow: 0.30, gaze: 0.05, fidget: 0.10, posture: 0.32, shoulder: 0.23 })
    : (cameraGaze
        ? { brow: 0.40, gaze: 0.30, fidget: 0.20, posture: 0,    shoulder: 0    }
        : { brow: 0.50, gaze: 0.05, fidget: 0.25, posture: 0,    shoulder: 0    });
  const nervScore = normBrow*w.brow + normGaze*w.gaze + normFidget*w.fidget + normPosture*w.posture + normShouldr*w.shoulder;
  // Smooth composure score with EMA (0=nervous, 1=composed)
  const targetComposure = 1 - nervScore;
  composureScore = EMA_ALPHA * targetComposure + (1 - EMA_ALPHA) * composureScore;

  // Thresholds — relative: fire when the normalized signal is in "bad" territory
  // browDown < confidentAnchor + 30% of range = relaxed; > confident + 50% = stressed
  const halfRange = (k) => (nervousAnchor[k] - confidentAnchor[k]) * 0.5;

  // Hand-near-face detection (self-adaptor gesture — Ekman & Friesen, 1972)
  // Uses PoseLandmarker only — FaceLandmarker may fail when hand covers the face.
  // Check the FINGER landmarks (index/pinky/thumb 17-22), not just wrists: when a hand
  // covers the face in a head+shoulders crop, the wrist sits at the bottom edge / off-frame
  // (y≈0.96-1.16, ~3-4x faceW from the nose) while the fingers are the points actually up
  // ON the face. Confirmed via on-screen readout (task #3). Fire on min distance to nose.
  let handNearFace = false;
  let hfMinDist = Infinity;
  if (pose && pose[LM.NOSE]) {
    const nose  = pose[LM.NOSE];
    const lEar  = pose[LM.LEFT_EAR];
    const rEar  = pose[LM.RIGHT_EAR];
    const faceW = (lEar && rEar) ? Math.abs(lEar.x - rEar.x) : 0.15;
    // 2.2x faceW: nose is the anchor but the face extends down to the chin, so a hand
    // covering the MOUTH lands ~1.8x faceW below the nose (measured live, task #3). Resting
    // hands sit at 3x+, so 2.2x catches mouth/chin coverage with margin but not idle hands.
    const thresh = faceW * 2.2;
    // Candidate points = hand/finger landmarks PLUS the midpoints of each forearm
    // (elbow↔wrist) and each hand (wrist↔index). A sleeve/arm pulled ACROSS the face puts
    // the wrist & fingers off to the sides (beyond 2.2x) while the forearm SPANS the face —
    // its midpoint sits right over the nose. Point-only checks miss a spanning limb. (task #3)
    const consider = (p) => {
      if (!p) return;
      const dx = p.x - nose.x, dy = p.y - nose.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < hfMinDist) hfMinDist = d;
    };
    const mid = (a, b) => (a && b) ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
    for (const idx of [LM.LEFT_INDEX, LM.RIGHT_INDEX, LM.LEFT_PINKY, LM.RIGHT_PINKY,
                       LM.LEFT_THUMB, LM.RIGHT_THUMB, LM.LEFT_WRIST, LM.RIGHT_WRIST]) {
      consider(pose[idx]); // no visibility gate — hand near face is often occluded (vis undef)
    }
    consider(mid(pose[LM.LEFT_ELBOW],  pose[LM.LEFT_WRIST]));   // forearm midpoint — catches an arm spanning the face
    consider(mid(pose[LM.RIGHT_ELBOW], pose[LM.RIGHT_WRIST]));
    consider(mid(pose[LM.LEFT_WRIST],  pose[LM.LEFT_INDEX]));   // hand midpoint
    consider(mid(pose[LM.RIGHT_WRIST], pose[LM.RIGHT_INDEX]));
    if (hfMinDist < thresh) handNearFace = true;
  }

  // 面部遮挡 / face blocked — driven purely by hand/forearm geometry (finger + forearm/hand
  // midpoints near the nose, computed above). We deliberately do NOT use a `!faceDetected`
  // occlusion branch: the MediaPipe FaceLandmarker is an unreliable occlusion signal — it stays
  // stuck on the face through a real sleeve cover (so it rarely helped), yet drops intermittently
  // under a brim/shadow (e.g. a cap), which made the cue false-fire constantly. The geometry
  // catches real hand/sleeve covers without that false-positive. (task: false-fire fix)
  const faceBlocked = handNearFace;

  const bad = {
    posture:   framed && headForwardAngle > confidentAnchor.headForwardAngle + halfRange("headForwardAngle"),
    shoulders: framed && earShoulderGap   < confidentAnchor.earShoulderGap   - halfRange("earShoulderGap") * 0.5,
    brow:      browDown > confidentAnchor.browDown + halfRange("browDown") * 0.6,
    smile:     smile < 0.06,
    gaze:      cameraGaze && headYaw > confidentAnchor.headYaw + halfRange("headYaw"),
    fidget:    fidget > confidentAnchor.fidget + halfRange("fidget"),
    face:      faceBlocked,
  };

  // Update sustained timers using real dt. Most signals decay at 2x (snap back when good).
  // `face` decays gently (0.5x): the pose finger landmarks jitter across the threshold, so a
  // hard decay would zero the timer on every 1-2 frame dropout and the cue would never fire.
  // Gentle decay bridges that jitter during a real cover, while a single stray frame still
  // decays away well before FACE_OBSERVE_MS (so transient blips don't false-fire). (task #3)
  for (const key of Object.keys(bad)) {
    const decay = key === "face" ? 0.5 : 2;
    sustained[key] = bad[key]
      ? (sustained[key] || 0) + dt
      : Math.max(0, (sustained[key] || 0) - dt * decay);
  }
  const badTension  = bad.posture && bad.brow;
  sustained.tension = badTension
    ? sustained.tension + dt
    : Math.max(0, sustained.tension - dt * 2);

  // Nervousness fires when composure drops into the nervous zone AND holds
  const badNervous = composureScore < 0.38;
  sustained.nervous = badNervous
    ? sustained.nervous + dt
    : Math.max(0, sustained.nervous - dt * 2);

  totalFrames++;
  if (!bad.posture && !bad.shoulders) goodPostureFrames++;

  // Accumulate session metrics when a session is active
  if (sessionActive && sessionMetrics) {
    const dtSec = dt / 1000;
    sessionMetrics.composureSum   += composureScore;
    sessionMetrics.composureCount += 1;
    sessionMetrics.totalFrames    += 1;
    if (!bad.posture && !bad.shoulders) sessionMetrics.uptimeFrames++;
    if (!bad.gaze)    sessionMetrics.eyeContactFrames++;
    if (!bad.brow)    sessionMetrics.browGoodFrames++;
    if (!bad.fidget)  sessionMetrics.fidgetGoodFrames++;
    if (!bad.face)    sessionMetrics.faceGoodFrames++;
    if (!bad.smile)   sessionMetrics.smileGoodFrames++;
    if (composureScore >= 0.55) {
      sessionMetrics.composedMs           += dt;
      sessionMetrics.currentComposedStreak += dt;
      if (sessionMetrics.currentComposedStreak > sessionMetrics.longestComposedStreakMs) {
        sessionMetrics.longestComposedStreakMs = sessionMetrics.currentComposedStreak;
      }
    } else {
      sessionMetrics.nervousMs += dt;
      sessionMetrics.currentComposedStreak = 0;
    }
    // Sample composure every ~1s for trend analysis (first-half vs second-half)
    const tsNow = performance.now();
    if (tsNow - sessionMetrics.lastTimelineSample >= 1000) {
      sessionMetrics.composureTimeline.push(composureScore);
      sessionMetrics.lastTimelineSample = tsNow;
    }
  }

  // 0–1 normalized for visual bars (relative to anchors)
  const sigNorm = {
    posture:   framed ? Math.min(1, normPosture) : 0,
    shoulders: framed ? Math.min(1, normShouldr) : 0,
    brow:      Math.min(1, normBrow),
    smile:     Math.min(1, smile * 2),
    gaze:      Math.min(1, normGaze),
    fidget:    Math.min(1, normFidget),
    face:      handNearFace ? 1 : 0,
  };

  // EMA smooth for bar display
  for (const key of Object.keys(ema)) {
    ema[key] = EMA_ALPHA * sigNorm[key] + (1 - EMA_ALPHA) * ema[key];
  }

  // Store raw signals for debug readout
  lastRawSignals = { headForwardDelta, earGapRatio, browDownAvg, browInnerUp, browDown, smile, headYaw, fidget, faceDetected, framed, composureScore, normBrow, normGaze };

  // Throttle DOM updates to ~5Hz
  const now = performance.now();
  if (now - lastDomUpdate < DOM_UPDATE_INTERVAL) return;
  lastDomUpdate = now;

  updateSignalBars(ema, bad, framed);
  updateComposureMeter(composureScore, framed);
  updatePet(composureScore, bad, now);

  if (!faceDetected) {
    setStatus("warn", "未检测到面部 — 请调整距离");
  } else if (!framed) {
    setStatus("warn", "请往后坐,让肩膀入镜");
  }

  // Cue priority (task #4, Atlas's call): sigh (acute-stress reset) > urgent (面部遮挡) > array order.
  // A plain find() returns the first array match, so when tension/nervous (which sit before face)
  // also match, the urgent face cue was never selected and stayed blocked by the 18s cooldown.
  // Resolve by explicit tier so the breathe-reset still outranks face, but face beats everything else.
  const allMatchingRules = CUE_RULES.filter(r => r.condition(sustained));
  const candidateRule =
    allMatchingRules.find(r => r.isSigh) ??
    allMatchingRules.find(r => r.urgent) ??
    allMatchingRules[0] ?? null;
  // Rate-limit: only switch to a new cue after CUE_COOLDOWN_MS has elapsed
  const nowMs = performance.now();
  const canFireNew = nowMs >= cueCooldownUntil;
  // An `urgent` cue (面部遮挡 — a blocked face is the most obvious, instantly-correctable
  // signal) preempts whatever's showing and BYPASSES the 18s global cooldown, gated only by
  // its own short self-cooldown so rapid cover/uncover doesn't re-spam. Without this, an 18s
  // cooldown from a minor cue (posture) blocked "别遮住脸" from showing at all.
  const isUrgent = candidateRule ? candidateRule.urgent === true : false;
  const canFire = isUrgent ? (nowMs >= faceCueCooldownUntil) : canFireNew;

  let activeRule = null;
  if (candidateRule) {
    if (candidateRule.key === lastActiveCueKey) {
      // Same cue still active — keep showing it (no cooldown check needed)
      activeRule = candidateRule;
    } else if (canFire) {
      // New cue past its cooldown — or an urgent cue preempting the current one — fire it
      activeRule = candidateRule;
      cueCount++;
      if (candidateRule.isSigh) spikeCount++;
      lastActiveCueKey = candidateRule.key;
      cueCooldownUntil = nowMs + CUE_COOLDOWN_MS;
      if (isUrgent) faceCueCooldownUntil = nowMs + FACE_CUE_COOLDOWN_MS;
      if (sessionActive && sessionMetrics) {
        sessionMetrics.cuesByKey[candidateRule.key] = (sessionMetrics.cuesByKey[candidateRule.key] || 0) + 1;
        if (candidateRule.isSigh) sessionMetrics.nervousSpikes++;
      }
    } else if (lastActiveCueKey) {
      // In cooldown and condition shifted — keep showing the previous cue if it still exists
      const prevRule = CUE_RULES.find(r => r.key === lastActiveCueKey);
      activeRule = prevRule ?? null;
    }
  }

  if (activeRule) {
    showCue(activeRule);
    if (faceDetected) setStatus(activeRule.severity, "教练中");
  } else {
    if (!candidateRule) lastActiveCueKey = null;
    showGoodState();
    if (faceDetected && framed) setStatus("good", "状态:良好");
  }
}

// ── UI helpers ────────────────────────────────────────────────────────────────
// ── Pet ───────────────────────────────────────────────────────────────────────
const PET_STATES = {
  great:   { emoji: "😊", bubble: null },
  neutral: { emoji: "🙂", bubble: null },
  watch:   { emoji: "👀", bubble: null },
  tense:   { emoji: "😟", bubble: "感觉有点紧绷 — 慢慢深呼一口气。" },
  slump:   { emoji: "😬", bubble: "稍微低了一点 — 坐直,命令你的空间。" },
  gaze:    { emoji: "👁",  bubble: "眼神带回镜头 — 你的观众就在那里。" },
};

function updatePet(score, bad, nowMs) {
  if (!calibrated) return;

  // Pick pet state from composure + which signal is most stressed
  let stateKey;
  if (score >= 0.72)      stateKey = "great";
  else if (score >= 0.55) stateKey = "neutral";
  else if (score >= 0.42) stateKey = "watch";
  else if (bad.brow || bad.shoulders) stateKey = "tense";
  else if (bad.posture)               stateKey = "slump";
  else if (bad.gaze)                  stateKey = "gaze";
  else                                stateKey = "tense";

  const state = PET_STATES[stateKey];
  if (petChar.textContent !== state.emoji) petChar.textContent = state.emoji;

  // Show bubble when: state degraded AND past cooldown AND a bubble exists
  if (nowMs > petBubbleUntil) petBubble.classList.add("hidden");

  if (stateKey !== lastPetState && lastPetState !== "" && state.bubble && nowMs >= cueCooldownUntil - CUE_COOLDOWN_MS / 2) {
    petBubble.textContent = state.bubble;
    petBubble.classList.remove("hidden");
    petBubbleUntil = nowMs + 8000; // show for 8s
  }
  lastPetState = stateKey;
}

function updateComposureMeter(score, framed) {
  if (!calibrated) return;
  const pct = Math.round(score * 100);
  composurePct.textContent = pct + "% 从容" + (framed ? "" : "(仅面部)");
  // Fill clip-path: score 0 = fully clipped (red end only), score 1 = full bar
  composureFill.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
  composureNeedle.style.left   = pct + "%";
}

function updateSignalBars(sigNorm, bad, framed) {
  for (const [key, { bar, val }] of Object.entries(bars)) {
    const postureSig = key === "posture" || key === "shoulders";
    if (postureSig && !framed) {
      bar.style.width = "0%";
      bar.className = "signal-bar";
      val.textContent = "—";
    } else {
      const pct = Math.round(sigNorm[key] * 100);
      bar.style.width = pct + "%";
      bar.className = "signal-bar" + (bad[key] ? (sustained[key] > OBSERVE_MS ? " alert" : " warn") : "");
      val.textContent = pct + "%";
    }
  }
}

function showCue(rule) {
  activeCue.classList.remove("empty");
  cueLabel.textContent  = "教练提示";
  if (cueIcon) cueIcon.textContent = rule.icon || "";
  cueText.textContent   = rule.cue;
  cueSource.textContent = rule.source;
  sighCard.classList.toggle("visible", !!rule.isSigh);
}

function showGoodState() {
  activeCue.classList.add("empty");
  cueLabel.textContent  = "状态";
  if (cueIcon) cueIcon.textContent = "";
  cueText.textContent   = "✓ 你很从容";
  cueSource.textContent = "";
  sighCard.classList.remove("visible");
}

function setStatus(severity, label) {
  statusDot.className = severity;
  statusLabel.textContent = label;
}

function updateStats() {
  if (!sessionStart) return;
  const secs = Math.floor((performance.now() - sessionStart) / 1000);
  sessionTimeEl.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  statUpright.textContent = totalFrames > 0 ? Math.round((goodPostureFrames / totalFrames) * 100) + "%" : "—";
  if (statComposureEl) {
    statComposureEl.textContent = calibrated ? Math.round(composureScore * 100) + "%" : "—";
  }
  statCues.textContent    = cueCount;
  statSpikes.textContent  = spikeCount;
  // Enable/disable start button based on calibration state
  startSessionBtn.disabled = !calibrated;
}

// ── Overlay drawing ───────────────────────────────────────────────────────────
function drawSkeleton(pose, faceLandmarks) {
  ctx.save();
  ctx.globalAlpha = 0.65;

  const W = canvasEl.width, H = canvasEl.height;

  // Shoulder + ear dots
  const pts = [LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER];
  for (const i of pts) {
    const lm = pose[i];
    if (!lm || (lm.visibility !== undefined && lm.visibility < 0.4)) continue;
    ctx.beginPath();
    ctx.arc(lm.x * W, lm.y * H, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#c8b8ff";
    ctx.fill();
  }

  const le = pose[LM.LEFT_EAR], re = pose[LM.RIGHT_EAR];
  const ls = pose[LM.LEFT_SHOULDER], rs = pose[LM.RIGHT_SHOULDER];
  if (le && re && ls && rs) {
    const earX = ((le.x + re.x) / 2) * W, earY = ((le.y + re.y) / 2) * H;
    const shX  = ((ls.x + rs.x) / 2) * W, shY  = ((ls.y + rs.y) / 2) * H;

    ctx.beginPath(); ctx.moveTo(earX, earY); ctx.lineTo(shX, shY);
    ctx.strokeStyle = "#c8b8ff"; ctx.lineWidth = 2; ctx.stroke();

    ctx.beginPath(); ctx.moveTo(ls.x * W, ls.y * H); ctx.lineTo(rs.x * W, rs.y * H);
    ctx.strokeStyle = "#7df9a0"; ctx.lineWidth = 2; ctx.stroke();
  }

  // Face brow indicator — draw a small arc above the brow area
  if (faceLandmarks) {
    // Brow region: landmarks ~55 (left brow inner) and ~285 (right brow inner)
    const lb = faceLandmarks[55], rb = faceLandmarks[285];
    const nose = faceLandmarks[4];
    if (lb && rb && nose) {
      ctx.beginPath();
      ctx.moveTo(lb.x * W, lb.y * H);
      ctx.lineTo(rb.x * W, rb.y * H);
      ctx.strokeStyle = ema.brow > 0.4 ? "#ef476f" : "rgba(200,184,255,0.5)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Nose dot
      ctx.beginPath();
      ctx.arc(nose.x * W, nose.y * H, 3, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(200,184,255,0.7)";
      ctx.fill();
    }
  }

  // Framing hint — shown when shoulders cut off or visibility low
  const lsVis = ls?.visibility ?? 0, rsVis = rs?.visibility ?? 0;
  if (!ls || !rs || lsVis < 0.4 || rsVis < 0.4 || (ls.y > 0.85 && rs.y > 0.85)) {
    ctx.globalAlpha = 0.88;
    ctx.font = "bold 14px -apple-system, sans-serif";
    ctx.fillStyle = "#ffd166";
    ctx.textAlign = "center";
    ctx.fillText("↕ Sit back so your shoulders are visible", W / 2, H - 16);
    ctx.textAlign = "left";
  }

  // Debug readout — press D to toggle
  if (debugMode && Object.keys(lastRawSignals).length) {
    ctx.globalAlpha = 0.9;
    ctx.font = "12px monospace";
    const lines = [
      `[D] face: ${lastRawSignals.faceDetected ? "✓" : "✗"} framed: ${lastRawSignals.framed ? "✓" : "✗"}`,
      `composure: ${(lastRawSignals.composureScore*100)?.toFixed(0)}%`,
      `browBlend: ${lastRawSignals.browDownAvg?.toFixed(3)} / inner ${lastRawSignals.browInnerUp?.toFixed(3)}`,
      `brow raw:  ${lastRawSignals.browDown?.toFixed(3)} norm: ${lastRawSignals.normBrow?.toFixed(2)}`,
      `gaze raw:  ${lastRawSignals.headYaw?.toFixed(3)} norm: ${lastRawSignals.normGaze?.toFixed(2)}`,
      `headFwd Δ: ${lastRawSignals.headForwardDelta?.toFixed(2)}`,
      `fidget:    ${lastRawSignals.fidget?.toFixed(4)}`,
      `calib C.brow:${confidentAnchor.browDown?.toFixed(3)} N.brow:${nervousAnchor.browDown?.toFixed(3)}`,
    ];
    const lineH = 16, pad = 8;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(pad, pad, 210, lineH * lines.length + pad);
    ctx.fillStyle = "#7df9a0";
    lines.forEach((l, i) => ctx.fillText(l, pad * 2, pad + lineH * (i + 1)));
  }

  ctx.restore();
}

// ── Error ─────────────────────────────────────────────────────────────────────
function showError(msg) {
  loadingEl.classList.add("hidden");
  errorMsg.textContent = msg;
  errorMsg.classList.add("visible");
}

// Surface any uncaught JS error visibly so bugs are diagnosable from a screenshot
window.addEventListener("error", (e) => {
  showError("JS error: " + e.message + " (line " + e.lineno + ")");
});
window.addEventListener("unhandledrejection", (e) => {
  showError("Unhandled promise: " + (e.reason?.message ?? String(e.reason)));
});

// ── Mode selector ─────────────────────────────────────────────────────────────
document.querySelectorAll(".mode-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.mode;
    if (mode === currentMode) return;
    currentMode = mode;
    CUE_RULES = SCENARIOS[mode].rules;
    document.querySelectorAll(".mode-btn").forEach(b => b.classList.toggle("active", b.dataset.mode === mode));
    // Reset cue state so stale coaching doesn't linger on mode switch
    lastActiveCueKey = null;
    Object.keys(sustained).forEach(k => { sustained[k] = 0; });
    lastActiveCueKey = null;
    cueCooldownUntil = 0;
    showGoodState();
  });
});

// ── Keyboard: D = toggle debug overlay ───────────────────────────────────────
document.addEventListener("keydown", (e) => {
  if (e.key === "d" || e.key === "D") debugMode = !debugMode;
});

// ── Questionnaire ─────────────────────────────────────────────────────────────
(function setupQuestionnaire() {
  let selectedMode = "presentation";

  document.querySelectorAll("#q-purpose .q-opt").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#q-purpose .q-opt").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      selectedMode = btn.dataset.mode;
    });
  });

  // Focus area: visual selection only
  document.querySelectorAll("#q-focus .q-opt").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#q-focus .q-opt").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });

  // Audience context → drives gaze behaviour
  document.querySelectorAll("#q-audience .q-opt").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#q-audience .q-opt").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      gazeTarget = btn.dataset.gaze;  // 'camera' or 'room'
    });
  });

  function proceedFromQuestionnaire() {
    questionnaireEl.classList.add("hidden");
    currentMode = selectedMode;
    CUE_RULES = SCENARIOS[currentMode].rules;
    document.querySelectorAll(".mode-btn").forEach(b => b.classList.toggle("active", b.dataset.mode === currentMode));
  }

  document.getElementById("q-start-btn").addEventListener("click", proceedFromQuestionnaire);
  document.getElementById("q-skip-btn").addEventListener("click", proceedFromQuestionnaire);
})();

// ── Session start / end ───────────────────────────────────────────────────────
startSessionBtn.addEventListener("click", () => {
  if (!calibrated) return;
  sessionActive  = true;
  sessionStart   = performance.now();
  sessionMetrics = {
    composureSum: 0, composureCount: 0,
    uptimeFrames: 0, totalFrames: 0,
    eyeContactFrames: 0,
    browGoodFrames: 0, fidgetGoodFrames: 0, faceGoodFrames: 0, smileGoodFrames: 0,
    cuesByKey: {},
    composedMs: 0, nervousMs: 0,
    currentComposedStreak: 0, longestComposedStreakMs: 0,
    nervousSpikes: 0,
    startTime: performance.now(),
    composureTimeline: [],
    lastTimelineSample: 0,
  };
  cueCount = 0; spikeCount = 0;
  startSessionBtn.classList.add("hidden");
  endSessionBtn.classList.remove("hidden");
});

endSessionBtn.addEventListener("click", () => {
  if (!sessionActive || !sessionMetrics) return;
  sessionActive = false;
  startSessionBtn.classList.remove("hidden");
  endSessionBtn.classList.add("hidden");
  showSessionSummary();
});

function showSessionSummary() {
  const m = sessionMetrics;
  if (!m) return;

  const durationMs  = performance.now() - m.startTime;
  const durationSec = Math.round(durationMs / 1000);
  const durationStr = `${Math.floor(durationSec / 60)}分 ${durationSec % 60}秒`;

  const composureAvg  = m.composureCount > 0 ? Math.round(m.composureSum  / m.composureCount * 100) : 0;
  const composedPct   = durationMs > 0       ? Math.round(m.composedMs    / durationMs       * 100) : 0;
  const uptimePct     = m.totalFrames > 0    ? Math.round(m.uptimeFrames  / m.totalFrames    * 100) : 0;
  const eyeContactPct = m.totalFrames > 0    ? Math.round(m.eyeContactFrames / m.totalFrames * 100) : 0;
  const browPct       = m.totalFrames > 0    ? Math.round(m.browGoodFrames   / m.totalFrames * 100) : 0;
  const fidgetPct     = m.totalFrames > 0    ? Math.round(m.fidgetGoodFrames / m.totalFrames * 100) : 0;
  const facePct       = m.totalFrames > 0    ? Math.round(m.faceGoodFrames   / m.totalFrames * 100) : 0;
  const smilePct      = m.totalFrames > 0    ? Math.round(m.smileGoodFrames  / m.totalFrames * 100) : 0;
  const streakSec     = Math.round(m.longestComposedStreakMs / 1000);

  summaryModeEl.textContent = `${SCENARIOS[currentMode].label} · ${durationStr}`;

  // ── localStorage: cross-session progress ─────────────────────────────────
  const prevAvgRaw = localStorage.getItem("copilot_composure_avg");
  const prevAvg    = prevAvgRaw ? parseInt(prevAvgRaw) : null;
  localStorage.setItem("copilot_composure_avg", composureAvg);
  let trendBadge;
  if (prevAvg !== null) {
    const delta = composureAvg - prevAvg;
    const sign  = delta >= 0 ? "+" : "";
    trendBadge  = `<span class="trend-badge ${delta >= 0 ? "up" : "down"}">${sign}${delta}% 较上次练习</span>`;
  } else {
    trendBadge  = `<span class="trend-badge baseline">首次练习 · 基线已建立</span>`;
  }

  // ── Hero: composure growth trend ─────────────────────────────────────────
  const timeline = m.composureTimeline;
  let heroHTML;
  if (timeline.length >= 4) {
    const mid  = Math.floor(timeline.length / 2);
    const avg  = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
    const f    = Math.round(avg(timeline.slice(0, mid)) * 100);
    const s    = Math.round(avg(timeline.slice(mid))    * 100);
    const diff = s - f;
    let trendMsg;
    if      (diff >= 8)           trendMsg = "越练越稳 — 你在成长";
    else if (f >= 65 && s >= 65)  trendMsg = "全程保持稳定";
    else if (diff <= -8)          trendMsg = "开场扎实,后段有波动";
    else                          trendMsg = "从容度均值";
    heroHTML = `<div class="summary-hero">
      <div class="hero-arrow">${f}% <span class="arr">→</span> ${s}%</div>
      <div class="hero-msg">${trendMsg}</div>
      ${trendBadge}
    </div>`;
  } else {
    heroHTML = `<div class="summary-hero">
      <div class="hero-arrow">${composureAvg}%</div>
      <div class="hero-msg">从容度均值</div>
      ${trendBadge}
    </div>`;
  }

  // ── Per-signal scorecard ──────────────────────────────────────────────────
  const signals = [
    { label: "姿态",   pct: uptimePct },
    { label: "眉头",   pct: browPct },
    { label: "稳定度", pct: fidgetPct },
    { label: "面部",   pct: facePct },
    ...(gazeTarget === "camera" ? [{ label: "眼神", pct: eyeContactPct }] : []),
    { label: "微笑",   pct: smilePct },
  ];
  const barColor = p => p >= 70 ? "var(--accent)" : p >= 50 ? "#d4922a" : "var(--terra)";
  const scorecardHTML = `<div class="sig-scorecard">
    ${signals.map(({ label, pct }) => `
      <div class="sig-sc-row">
        <span class="sig-sc-label">${label}</span>
        <div class="sig-sc-wrap"><div class="sig-sc-fill" style="width:${pct}%;background:${barColor(pct)}"></div></div>
        <span class="sig-sc-pct">${pct}%</span>
      </div>`).join("")}
  </div>`;

  // ── Stats row ─────────────────────────────────────────────────────────────
  summaryStatsEl.innerHTML = [
    ["从容时长",   composedPct + "%"],
    ["最长从容",   streakSec + " 秒"],
    ["触发提示",   cueCount + " 次"],
    ...(spikeCount > 0 ? [["紧张峰值", spikeCount + " 次"]] : []),
  ].map(([l, v]) => `<div class="summary-stat"><span>${l}</span><span>${v}</span></div>`).join("");

  // ── 做得好 ────────────────────────────────────────────────────────────────
  const wins = [];
  if (cueCount === 0)                    wins.push("全程零提示 — 这是自律的在场感。");
  if (composureAvg >= 70)                wins.push(`从容度均值 ${composureAvg}% — 稳定输出。`);
  if (composedPct >= 65)                 wins.push(`${composedPct}% 的时间保持从容状态。`);
  if (uptimePct >= 78)                   wins.push(`姿态 ${uptimePct}% 的时间挺拔开放。`);
  if (gazeTarget === "camera" && eyeContactPct >= 72) wins.push(`眼神接触 ${eyeContactPct}% — 镜头存在感强。`);
  if (streakSec >= 30)                   wins.push(`最长从容 ${streakSec} 秒连续不间断。`);
  if (spikeCount === 0 && cueCount > 0)  wins.push("没有紧张峰值 — 你在它升级前就恢复了。");
  if (wins.length === 0) wins.push("你来了,你练了 — 这就是今天最重要的事。");

  // ── 下次注意 ──────────────────────────────────────────────────────────────
  const cueSorted = Object.entries(m.cuesByKey).sort((a, b) => b[1] - a[1]);
  const improveMap = {
    brow:      "注意额头的紧绷 — 一次慢呼气可以松开它。",
    posture:   "感到弓背时先用坐骨扎根,再把背拉直。",
    gaze:      "多把眼神锚定到镜头上 — 哪怕几次刻意的直视。",
    shoulders: "感到封闭时,肩膀往后滚一次,打开胸腔。",
    fidget:    "刻意放慢手的动作 — 安静读起来就是自信。",
    smile:     "放松的表情让对方安心 — 嘴角微微上扬就够了。",
    tension:   "有几次紧张积累 — 生理叹息是你的主要重置键。",
    nervous:   "多个信号同时飙升 — 更早察觉这个复合模式,叹息清空它。",
    face:      "注意遮住脸的动作 — 让对方看见你才能建立真实的连接。",
  };
  const improvements = cueSorted.slice(0, 2).map(([key]) => improveMap[key]).filter(Boolean);
  if (composureAvg < 50 && !improvements.length) improvements.push("整体从容度偏低 — 生理叹息是主要工具。主动提前用它。");
  if (improvements.length === 0) improvements.push("继续保持 — 你的信号模式已经相当扎实了。");

  // ── Render ────────────────────────────────────────────────────────────────
  summaryTakeawaysEl.innerHTML = heroHTML + scorecardHTML +
    `<div class="summary-section wins">
       <h4>做得好</h4>
       ${wins.map(w => `<div class="summary-item">${w}</div>`).join("")}
     </div>
     <div class="summary-section improve">
       <h4>下次注意</h4>
       ${improvements.map(i => `<div class="summary-item">${i}</div>`).join("")}
     </div>`;

  summaryStreakEl.textContent    = "";
  summaryEncourageEl.textContent = "";

  sessionSummaryEl.classList.remove("hidden");
}

// ── Boot ──────────────────────────────────────────────────────────────────────
init();
