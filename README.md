# VisionAI — Verify What's Real

Multimodal deepfake detection and conversational media verification web app. Append `?mode=school` to the URL to show the **CBSE Class 11 AI Capstone Project** badge, academic footer, and **Viva Guide**.

## 1. Deploy on Cloudflare Pages (Recommended — No `server.ts` Needed)

This project ships with both a **static Vite React build** (`dist/`) and **Cloudflare Pages Functions** (`functions/api/*`) that securely read `GEMINI_API_KEY` on the server:

1. Push this repository to GitHub or upload it in **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Set build configuration:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. Under **Settings → Environment variables**, add:
   - `GEMINI_API_KEY` = your Gemini API key (mark as **Secret**)
4. Deploy! Cloudflare Pages automatically serves the static app from `dist/` and routes `/api/*` requests to `functions/api/*`.

## 2. Run Locally

1. **Install Node.js 20+**.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and add your key (never hardcode keys in source files):
   ```env
   GEMINI_API_KEY=your_actual_key_here
   PORT=3000
   ```
4. Start the local dev server:
   ```bash
   npm run dev
   ```
   Open **http://localhost:3000** (or **http://localhost:3000/?mode=school** for the academic edition).

To verify the standalone static build:
```bash
npm run build
```

## 3. Client-Side Media Guardrails

- All local visual forensics (**ELA**, **Noiseprint**, **2D FFT**, **Smart Crops**, heatmaps, and **EXIF/DQT/C2PA** metadata) run directly on the **original uploaded file** in the browser first.
- Before sending media to the API, images are automatically compressed/resized to **max 1024px**, videos are capped at **60s / 12 MB**, and audio clips are capped at **120s / 8 MB** with friendly messages.

## 4. Health Check

Visit `/api/health` on either localhost or Cloudflare Pages to confirm `apiKeyConfigured: true` and inspect the active model fallback chain.
