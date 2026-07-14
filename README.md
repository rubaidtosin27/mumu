# 🖐️ GestureVision — Real-Time Hand Gesture Photo Display (Tasks Vision Edition)

A ground-up rebuild of the gesture-photo app using Google's **current**
MediaPipe Tasks Vision API (`HandLandmarker`) instead of the legacy
`@mediapipe/hands` + `@mediapipe/camera_utils` packages. This is a
separate, standalone project — it does not modify or depend on any
previous version.

Open the link, allow the camera, hold up 1–4 fingers or a closed fist:

```
1 finger    → photo1.jpg
2 fingers   → photo2.jpg
3 fingers   → photo3.jpg
4 fingers   → photo4.jpg
closed fist → photo5.jpg
```

---

## What changed vs. the old Camera Utils version

| | Old version | GestureVision (this project) |
|---|---|---|
| Detection API | `@mediapipe/hands` (legacy) | `@mediapipe/tasks-vision` → `HandLandmarker` (current) |
| Camera acquisition | `@mediapipe/camera_utils` `Camera` wrapper | Raw `navigator.mediaDevices.getUserMedia()` |
| Frame loop | Library-driven `onFrame` callback | Self-driven `requestAnimationFrame` loop calling `detectForVideo()` |
| Model loading | Implicit inside `Hands` | Explicit `FilesetResolver` + `.task` model file from Google's model CDN |
| Everything else (finger counting, 500ms debounce, gesture→photo mapping, mirror/fullscreen/FPS, UI) | same idea | same idea, adapted to the new landmark result shape |

---

## How it works (architecture)

| Layer | Technology | Runs where |
|---|---|---|
| Camera access | `navigator.mediaDevices.getUserMedia()` | Browser |
| Hand detection & landmarks | **MediaPipe Tasks Vision — `HandLandmarker`** (WASM) | Browser |
| Finger counting & debounce | Plain JavaScript | Browser |
| App shell, images, styling | Flask (Python) + HTML/CSS | Server |

Detection runs entirely client-side for the same reason as before: real
-time gesture recognition needs near-zero per-frame latency, which a
round trip to a Python backend can't deliver smoothly on free hosting —
and it means your friend's webcam video never leaves their device.
Flask's job is simply to serve the page, the script, and the 5 photos.

---

## Project structure

```
GestureVision/
├── app.py                  # Flask app: serves pages + images
├── requirements.txt
├── Procfile                 # Start command for Render/Railway
├── Dockerfile                # For Hugging Face Spaces / any Docker host
├── render.yaml                # Render.com one-click blueprint
├── .gitignore
├── templates/
│   └── index.html           # Single-page app shell (loads main.js as an ES module)
├── static/
│   ├── css/
│   │   └── style.css        # Dark HUD-style responsive UI
│   └── js/
│       └── main.js          # getUserMedia + HandLandmarker + finger counting + debounce
├── assets/
│   └── images/
│       ├── photo1.jpg … photo5.jpg
├── README.md
└── DEPLOYMENT.md
```

> Replace `assets/images/photo1.jpg` … `photo5.jpg` with your own photos
> — keep the exact same filenames and folder location.

---

## Run it locally

Requirements: Python 3.9+, a webcam, and a modern browser (ES modules +
WebGL support — any current Chrome/Edge/Firefox/Safari works).

```bash
cd GestureVision
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

Open **http://localhost:5000**. Allow camera access when prompted. The
first load takes an extra second or two to download the hand-detection
model from Google's CDN (cached by the browser after that).

Production-style local run:

```bash
gunicorn app:app --bind 0.0.0.0:5000 --workers 2 --threads 4
```

---

## Sharing it with your friend

See **[DEPLOYMENT.md](DEPLOYMENT.md)** for Render, Railway, Hugging Face
Spaces, and Replit — all give a public HTTPS URL (required for camera
access outside of `localhost`).

---

## Customizing detection

Tunable constants are at the top of `static/js/main.js`:

```js
const DEBOUNCE_MS = 500;                       // how long a gesture must hold steady
const MIN_HAND_DETECTION_CONFIDENCE = 0.6;
const MIN_HAND_PRESENCE_CONFIDENCE = 0.6;
const MIN_TRACKING_CONFIDENCE = 0.6;
const NUM_HANDS = 1;                           // only ever track one hand
const NO_HAND_GRACE_MS = 250;                  // ignore brief tracking flicker
```

The MediaPipe model itself is configured here:

```js
const MODEL_ASSET_PATH =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
```

Google also publishes a heavier `float16`→ full-precision variant and a
lighter/faster `lite` model under the same
`mediapipe-models/hand_landmarker/` path if you want to trade accuracy
for speed, or vice versa.

---

## Browser & device support

- ✅ Desktop Chrome / Edge / Firefox / Safari
- ✅ Android Chrome
- ✅ iOS Safari 15.4+ (requires HTTPS, provided automatically by any of
  the deployment options)
- Performance target: 20+ FPS on a mid-range laptop or phone (live FPS
  counter shown in the bottom status bar). `delegate: "GPU"` is
  requested first and MediaPipe falls back to CPU automatically if the
  device/browser doesn't support WebGL delegation.

---

## License

Use, modify, and share freely for personal or educational projects.
