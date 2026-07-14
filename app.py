"""
GestureVision — Flask backend
==============================================
This server serves the app shell, static assets, and the 5 gesture
images. All computer vision — hand detection, landmark extraction, and
finger counting — runs client-side in the browser using Google's
MediaPipe Tasks Vision API (HandLandmarker), fed by a raw
navigator.mediaDevices.getUserMedia() stream. No video frame is ever
sent to this server.
"""

import os
from flask import Flask, render_template, send_from_directory

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
ASSETS_DIR = os.path.join(BASE_DIR, "assets", "images")

app = Flask(__name__, static_folder="static", template_folder="templates")

# Gesture key -> image filename. Passed into the template so the frontend
# never hardcodes filenames.
GESTURE_IMAGES = {
    "1": "photo1.jpg",     # 1 finger raised
    "2": "photo2.jpg",     # 2 fingers raised
    "3": "photo3.jpg",     # 3 fingers raised
    "4": "photo4.jpg",     # 4 fingers raised
    "fist": "photo5.jpg",  # closed fist (0 fingers)
}


@app.route("/")
def index():
    return render_template("index.html", gesture_images=GESTURE_IMAGES)


@app.route("/assets/images/<path:filename>")
def serve_gesture_image(filename):
    return send_from_directory(ASSETS_DIR, filename)


@app.route("/healthz")
def healthz():
    return {"status": "ok"}


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug_mode = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug_mode)
