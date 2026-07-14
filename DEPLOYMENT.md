# Deployment Guide — GestureVision

Same deployment shape as any Flask app: `gunicorn` as the production
server, served over HTTPS (required for camera access in the browser
outside of `localhost`).

Push to GitHub first (Render, Railway, and Hugging Face Spaces all deploy
from Git):

```bash
cd GestureVision
git init
git add .
git commit -m "Initial commit: GestureVision"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## Option 1 — Render (recommended, easiest)

1. https://render.com → sign up / log in (free tier available).
2. **New +** → **Web Service** → connect GitHub → select this repo.
3. Render reads `render.yaml` automatically. If not detected manually set:
   - **Environment**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --threads 4`
   - **Instance Type**: `Free`
4. **Create Web Service** → wait for the build.
5. You get a URL like `https://gesturevision.onrender.com` — share it.

> Free tier sleeps after ~15 min idle, wakes in ~30-60s on next visit.

---

## Option 2 — Railway

1. https://railway.app → sign up / log in.
2. **New Project** → **Deploy from GitHub repo** → select this repo.
3. Railway reads the `Procfile` automatically — no extra config needed.
4. Service → **Settings** → **Networking** → **Generate Domain**.
5. You get a URL like `https://gesturevision-production.up.railway.app`.

---

## Option 3 — Hugging Face Spaces

1. https://huggingface.co → sign up / log in.
2. Profile → **New Space** → choose **Docker** as the Space SDK (this
   project includes a ready `Dockerfile`).
3. Set visibility to **Public**.
4. Push this project to the Space's Git remote (shown on the Space page),
   or upload all files/folders via the **Files** tab, keeping the same
   structure.
5. The Space builds the Docker image and starts it on port `7860`
   automatically.
6. Live at `https://huggingface.co/spaces/<your-username>/<space-name>` —
   use the "Embed this Space" direct `...hf.space` URL for the cleanest
   link to share.

---

## Option 4 — Replit

1. https://replit.com → sign up / log in.
2. **Create Repl** → **Import from GitHub** (paste this repo's URL), or
   upload the folder directly.
3. In the **Shell** tab:
   ```bash
   pip install -r requirements.txt
   ```
4. Set/edit `.replit`:
   ```toml
   run = "gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --threads 4"
   ```
5. Click **Run**. Use the preview pane's "open in new tab" icon to get
   the direct public URL, e.g. `https://gesturevision.<username>.repl.co`.

---

## Connecting a custom domain

- **Render**: Service → **Settings** → **Custom Domains** → add the
  CNAME/A record it gives you at your DNS provider.
- **Railway**: Service → **Settings** → **Networking** → **Custom
  Domain** → add the CNAME record shown.
- **Hugging Face Spaces**: Space → **Settings** → **Custom domain**
  (requires a paid hardware tier; free Spaces only get the `hf.space`
  URL).
- **Replit**: Repl → **Settings** → **Domains** → **Link a domain** →
  add the records shown.

All four issue free HTTPS certificates automatically once DNS
propagates (minutes to ~24 hours).

---

## Quick reference

```bash
# Local run
pip install -r requirements.txt
python app.py

# Local production-style run
gunicorn app:app --bind 0.0.0.0:5000 --workers 2 --threads 4

# Push to GitHub
git init && git add . && git commit -m "Initial commit"
git remote add origin <your-repo-url>
git push -u origin main
```
