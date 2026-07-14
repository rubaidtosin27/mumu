/**
 * GESTUREVISION — Hardened Client-Side Logic (Tasks Vision Edition)
 * Includes: Secure context detection, GPU->CPU failover, Constraint fallback,
 * Tab-visibility state management, and Per-frame crash isolation.
 */

import {
  HandLandmarker,
  FilesetResolver,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17/vision_bundle.mjs";

(() => {
  "use strict";

  // ---- Config ------------------------------------------------------------
  const DEBOUNCE_MS = 300;             // Reduced to 300ms for snappy responsiveness
  const NO_HAND_HIDE_MS = 300;         
  const FRAME_BUFFER_SIZE = 5;         
  const FINGER_UP_THRESHOLD = 0.02;    
  const MIN_HANDEDNESS_SCORE = 0.5;    

  const MIN_HAND_DETECTION_CONFIDENCE = 0.45; // Tuned for low-light stability
  const MIN_HAND_PRESENCE_CONFIDENCE = 0.45;
  const MIN_TRACKING_CONFIDENCE = 0.45;
  const NUM_HANDS = 1;                 

  const MODEL_ASSET_PATH =
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
  const WASM_BASE_URL =
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17/wasm";

  const GESTURE_META = {
    "1":    { label: "ONE FINGER",    accentVar: "--accent-1" },
    "2":    { label: "TWO FINGERS",   accentVar: "--accent-2" },
    "3":    { label: "THREE FINGERS", accentVar: "--accent-3" },
    "4":    { label: "FOUR FINGERS",  accentVar: "--accent-4" },
    "fist": { label: "CLOSED FIST",   accentVar: "--accent-fist" },
    "none": { label: "NO HAND",       accentVar: "--accent-idle" },
  };

  const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
  ];

  const GESTURE_IMAGES = window.__GESTURE_IMAGES__ || {};

  // ---- DOM Refs ------------------------------------------------------------
  const videoEl = document.getElementById("inputVideo");
  const canvasEl = document.getElementById("overlayCanvas");
  const canvasCtx = canvasEl.getContext("2d");

  const loadingState = document.getElementById("loadingState");
  const loadingText = document.getElementById("loadingText");
  const errorState = document.getElementById("errorState");
  const errorTitle = document.getElementById("errorTitle");
  const errorSub = document.getElementById("errorSub");
  const reloadBtn = document.getElementById("reloadBtn");

  const statusDot = document.getElementById("statusDot");
  const statusText = document.getElementById("statusText");

  const gestureLabelEl = document.getElementById("gestureLabel");
  const gestureImageEl = document.getElementById("gestureImage");
  const imagePlaceholderEl = document.getElementById("imagePlaceholder");

  const lockRingFill = document.getElementById("lockRingFill");
  const lockPercentEl = document.getElementById("lockPercent");

  const fpsValEl = document.getElementById("fpsVal");
  const handValEl = document.getElementById("handVal");
  const fingersValEl = document.getElementById("fingersVal");
  const modeValEl = document.getElementById("modeVal");

  const mirrorBtn = document.getElementById("mirrorBtn");
  const fullscreenBtn = document.getElementById("fullscreenBtn");
  const appEl = document.getElementById("app");

  // ---- State ------------------------------------------------------------
  let handLandmarker = null;
  let currentLockedGesture = "none"; 
  let candidateGesture = "none";     
  let candidateSince = 0;            
  let lastHandSeenAt = 0;            
  let mirrored = true;
  let lastVideoTime = -1;
  let rafId = null;
  let rawHistory = [];               
  let isTabActive = true;

  let frameCount = 0;
  let lastFpsSample = performance.now();
  const LOCK_RING_CIRCUMFERENCE = 2 * Math.PI * 19;

  const TIP = { index: 8, middle: 12, ring: 16, pinky: 20 };
  const PIP = { index: 6, middle: 10, ring: 14, pinky: 18 };

  // ---- Finger Counting Geometry ------------------------------------------
  function countExtendedFingers(landmarks) {
    let count = 0;
    for (const finger of ["index", "middle", "ring", "pinky"]) {
      const tip = landmarks[TIP[finger]];
      const pip = landmarks[PIP[finger]];
      if (tip.y < pip.y - FINGER_UP_THRESHOLD) count++;
    }
    return count;
  }

  function classifyGesture(landmarks) {
    const count = countExtendedFingers(landmarks);
    if (count === 0) return "fist";
    return String(count);
  }

  function majorityVote(history) {
    if (history.length === 0) return "none";
    const counts = new Map();
    for (const key of history) counts.set(key, (counts.get(key) || 0) + 1);

    let bestKey = history[history.length - 1];
    let bestCount = 0;
    for (let i = history.length - 1; i >= 0; i--) {
      const key = history[i];
      const c = counts.get(key);
      if (c > bestCount) {
        bestCount = c;
        bestKey = key;
      }
    }
    return bestKey;
  }

  function processGestureFrame(rawKey, now, hasHand) {
    rawHistory.push(rawKey);
    if (rawHistory.length > FRAME_BUFFER_SIZE) rawHistory.shift();

    const noHandDuration = now - lastHandSeenAt;
    if (!hasHand && noHandDuration >= NO_HAND_HIDE_MS) {
      if (currentLockedGesture !== "none") {
        currentLockedGesture = "none";
        commitGesture("none");
      }
      candidateGesture = "none";
      candidateSince = now;
      rawHistory.length = 0;
      renderLockRing(0, "none");
      return;
    }

    const stableKey = majorityVote(rawHistory);

    if (stableKey !== candidateGesture) {
      candidateGesture = stableKey;
      candidateSince = now;
    }

    const elapsed = now - candidateSince;
    const progress = Math.min(1, elapsed / DEBOUNCE_MS);
    renderLockRing(progress, candidateGesture);

    if (progress >= 1 && candidateGesture !== currentLockedGesture) {
      currentLockedGesture = candidateGesture;
      commitGesture(currentLockedGesture);
    }
  }

  function renderLockRing(progress, pendingKey) {
    const offset = LOCK_RING_CIRCUMFERENCE * (1 - progress);
    lockRingFill.style.strokeDashoffset = String(offset);
    lockPercentEl.textContent = `${Math.round(progress * 100)}%`;
    setAccent(pendingKey, progress >= 1);
  }

  function commitGesture(key) {
    const meta = GESTURE_META[key] || GESTURE_META.none;
    gestureLabelEl.textContent = meta.label;
    handValEl.textContent = key === "none" ? "NONE" : "DETECTED";
    fingersValEl.textContent = key === "none" ? "–" : (key === "fist" ? "0" : key);

    if (key === "none") {
      gestureImageEl.classList.remove("visible");
      imagePlaceholderEl.classList.remove("hidden");
      return;
    }

    const filename = GESTURE_IMAGES[key];
    if (!filename) return;

    gestureImageEl.classList.remove("visible");
    const nextSrc = `/assets/images/${filename}`;
    window.setTimeout(() => {
      gestureImageEl.src = nextSrc;
      gestureImageEl.alt = meta.label;
      imagePlaceholderEl.classList.add("hidden");
      if (isTabActive) requestAnimationFrame(() => gestureImageEl.classList.add("visible"));
    }, 120);
  }

  function setAccent(key, full) {
    const meta = GESTURE_META[key] || GESTURE_META.none;
    const root = document.documentElement;
    const resolved = getComputedStyle(root).getPropertyValue(meta.accentVar).trim();
    root.style.setProperty("--accent", resolved);
    root.style.setProperty("--accent-glow", hexToRgba(resolved, full ? 0.45 : 0.25));
  }

  function hexToRgba(hex, alpha) {
    const h = hex.replace("#", "");
    const bigint = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
    return `rgba(${(bigint >> 16) & 255}, ${(bigint >> 8) & 255}, ${bigint & 255}, ${alpha})`;
  }

  function drawLandmarks(landmarks) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);

    if (mirrored) {
      canvasCtx.translate(canvasEl.width, 0);
      canvasCtx.scale(-1, 1);
    }

    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    canvasCtx.strokeStyle = "rgba(255,255,255,0.35)";
    canvasCtx.lineWidth = 2;
    for (const [a, b] of HAND_CONNECTIONS) {
      const p1 = landmarks[a]; const p2 = landmarks[b];
      canvasCtx.beginPath();
      canvasCtx.moveTo(p1.x * canvasEl.width, p1.y * canvasEl.height);
      canvasCtx.lineTo(p2.x * canvasEl.width, p2.y * canvasEl.height);
      canvasCtx.stroke();
    }

    canvasCtx.fillStyle = accent || "#38bdf8";
    for (const point of landmarks) {
      canvasCtx.beginPath();
      canvasCtx.arc(point.x * canvasEl.width, point.y * canvasEl.height, 3, 0, 2 * Math.PI);
      canvasCtx.fill();
    }
    canvasCtx.restore();
  }

  // ---- MediaPipe HandLandmarker Setup with GPU->CPU Failover --------------
  async function createHandLandmarker() {
    const vision = await FilesetResolver.forVisionTasks(WASM_BASE_URL);
    const baseConfig = {
      runningMode: "VIDEO",
      numHands: NUM_HANDS,
      minHandDetectionConfidence: MIN_HAND_DETECTION_CONFIDENCE,
      minHandPresenceConfidence: MIN_HAND_PRESENCE_CONFIDENCE,
      minTrackingConfidence: MIN_TRACKING_CONFIDENCE,
    };

    try {
      // Primary try with GPU Delegation
      return await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_ASSET_PATH, delegate: "GPU" },
        ...baseConfig
      });
    } catch (gpuError) {
      console.warn("WebGL GPU initialization failed. Falling back to CPU delegate...", gpuError);
      // Absolute fallback to CPU delegate
      return await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_ASSET_PATH, delegate: "CPU" },
        ...baseConfig
      });
    }
  }

  // ---- Camera Acquisition with Fallbacks & Feature Gates -----------------
  async function startWebcam() {
    // 1. Check for Unsecure Origin / MediaDevices Block
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const secureErr = new Error("InsecureContextError");
      secureErr.name = "InsecureContextError";
      throw secureErr;
    }

    const primaryConstraints = {
      video: { width: { ideal: 960 }, height: { ideal: 720 }, facingMode: "user" },
      audio: false
    };

    const fallbackConstraints = { video: true, audio: false };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
    } catch (err) {
      if (err.name === "OverconstrainedError" || err.name === "ConstraintNotSatisfiedError") {
        console.warn("Primary constraints rejected. Retrying with fallback limits...");
        stream = await navigator.mediaDevices.getUserMedia(fallbackConstraints);
      } else {
        throw err;
      }
    }

    videoEl.srcObject = stream;
    
    // Wire mid-session tracking failure/disconnection events
    stream.getVideoTracks()[0].addEventListener("ended", () => {
      showCameraError({ name: "TrackEndedError" });
    });

    await new Promise((resolve) => { videoEl.onloadedmetadata = () => resolve(); });
    await videoEl.play();
  }

  // ---- Detection Loop with Crash Isolation & Visibility Pauses -----------
  function detectionLoop() {
    if (!isTabActive) return; // Freeze processing loop if running in background tab

    const now = performance.now();

    if (videoEl.currentTime !== lastVideoTime && videoEl.readyState >= 2) {
      lastVideoTime = videoEl.currentTime;

      if (canvasEl.width !== videoEl.videoWidth && videoEl.videoWidth > 0) {
        canvasEl.width = videoEl.videoWidth;
        canvasEl.height = videoEl.videoHeight;
      }

      let hasHand = false;
      let rawKey = "none";

      try {
        // Wrap specific inference frame in try/catch to achieve total pipeline isolation
        const results = handLandmarker.detectForVideo(videoEl, now);

        frameCount++;
        if (now - lastFpsSample >= 500) {
          const fps = Math.round((frameCount * 1000) / (now - lastFpsSample));
          fpsValEl.textContent = String(fps);
          frameCount = 0;
          lastFpsSample = now;
        }

        if (results.landmarks && results.landmarks.length > 0) {
          const score = results.handedness?.[0]?.[0]?.score ?? 1;
          if (score >= MIN_HANDEDNESS_SCORE) {
            hasHand = true;
            const landmarks = results.landmarks[0];
            drawLandmarks(landmarks);
            rawKey = classifyGesture(landmarks);
            lastHandSeenAt = now;
          }
        }
      } catch (inferenceCrash) {
        console.error("Isolated inference crash caught for current frame:", inferenceCrash);
      }

      if (!hasHand) canvasCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      processGestureFrame(rawKey, now, hasHand);
    }

    rafId = requestAnimationFrame(detectionLoop);
  }

  // ---- Boot Sequence & Error Decoupling ----------------------------------
  function setStatus(kind) {
    statusDot.className = "dot";
    if (kind === "live") {
      statusDot.classList.add("live");
      statusText.textContent = "TRACKING";
    } else if (kind === "warn") {
      statusDot.classList.add("warn");
      statusText.textContent = "STARTING";
    } else if (kind === "error") {
      statusDot.classList.add("error");
      statusText.textContent = "CAMERA ERROR";
    }
  }

  function showCameraError(err) {
    if (rafId) cancelAnimationFrame(rafId);
    loadingState.hidden = true;
    errorState.hidden = false;
    setStatus("error");

    if (err && err.name === "InsecureContextError") {
      errorTitle.textContent = "Security Block: HTTPS Required";
      errorSub.textContent = "Webcam interfaces are restricted on unsecure connections. Please switch to localhost or map over an HTTPS origin domain.";
    } else if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
      errorTitle.textContent = "Camera access denied";
      errorSub.textContent = "Enable camera permission for this site in your browser settings, then click reload.";
    } else if (err && err.name === "NotFoundError") {
      errorTitle.textContent = "No camera found";
      errorSub.textContent = "Verify physical device integration, attach a functional webcam, and reload.";
    } else if (err && err.name === "TrackEndedError") {
      errorTitle.textContent = "Camera Hardware Disconnected";
      errorSub.textContent = "The active video feed ended abruptly. Ensure the cable is plugged in properly and reload.";
    } else {
      errorTitle.textContent = "Could not start GestureVision";
      errorSub.textContent = "Something went wrong loading the camera or the hand model. Click reload to retry.";
    }
  }

  async function boot() {
    errorState.hidden = true;
    loadingState.hidden = false;
    setStatus("warn");
    try {
      loadingText.textContent = "Requesting secure camera sync…";
      await startWebcam();

      loadingText.textContent = "Loading optimized model layer…";
      handLandmarker = await createHandLandmarker();

      loadingState.hidden = true;
      setStatus("live");
      lastHandSeenAt = performance.now();
      detectionLoop();
    } catch (err) {
      showCameraError(err);
    }
  }

  // ---- System Event Listeners --------------------------------------------
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      isTabActive = false;
      if (rafId) cancelAnimationFrame(rafId);
    } else {
      if (!isTabActive && handLandmarker && videoEl.srcObject) {
        isTabActive = true;
        lastVideoTime = -1;
        rafId = requestAnimationFrame(detectionLoop);
      }
    }
  });

  reloadBtn.addEventListener("click", () => {
    boot();
  });

  mirrorBtn.addEventListener("click", () => {
    mirrored = !mirrored;
    videoEl.classList.toggle("no-mirror", !mirrored);
    modeValEl.textContent = mirrored ? "MIRRORED" : "NATURAL";
    mirrorBtn.classList.toggle("active", !mirrored);
  });

  fullscreenBtn.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      appEl.requestFullscreen?.();
      fullscreenBtn.classList.add("active");
    } else {
      document.exitFullscreen?.();
      fullscreenBtn.classList.remove("active");
    }
  });

  document.addEventListener("fullscreenchange", () => {
    fullscreenBtn.classList.toggle("active", Boolean(document.fullscreenElement));
  });

  window.addEventListener("beforeunload", () => {
    if (rafId) cancelAnimationFrame(rafId);
    const stream = videoEl.srcObject;
    if (stream) stream.getTracks().forEach((track) => track.stop());
  });

  boot();
})();
