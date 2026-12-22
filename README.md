<p align="center">
  <img src="assets/logo-png.png" alt="ResBerry" width="140" />
</p>

<h1 align="center">ResBerry</h1>

<p align="center">
  Privacy-first, ATS-safe LaTeX resume builder with tailored role variants, deterministic 1-page Auto-Fit, and an isolated offline Tectonic compiler.
</p>

---

## Preview

<p align="center">
  <img src="assets/1st.png" alt="ResBerry home and pipeline overview" width="100%" />
</p>

<p align="center">
  <img src="assets/2nd.png" alt="ResBerry workflow grid and step finder" width="100%" />
</p>

<p align="center">
  <img src="assets/3rd.png" alt="ResBerry 9-step editor and export controls" width="100%" />
</p>

---

## Features

- **9-Step Guided Editor** — Single full-name field, inline Markdown (`**bold**`, `*italic*`, links), drag-and-drop plus keyboard Move Up / Down reordering, and a 60 fps live HTML preview.
- **Tailored Role Variants** — Show, hide, rename, or reorder sections and bullets per job without duplicating your master resume.
- **3 ATS-Safe Templates & 12 Fonts** — Single-column layouts (`Universal ATS`, `Compact Tech`, `Classic Serif`) with `Lato`, `Roboto`, `Open Sans`, `EB Garamond 12`, `TeX Gyre`, `Carlito`, `Caladea`, `Liberation Sans`, and `Latin Modern`. Common ligatures are disabled so `pdftotext` and ATS parsers read every keyword cleanly.
- **Deterministic Auto-Fit** — Automatically tightens spacing, margins, and font size (down to a readable `9.2pt` / `0.35 in` floor) to fit your target page count.
- **Built-in ATS Audit & Safe Imports** — Run offline `pdftotext` checks with job description keyword matching, or import `.pdf`, `.tex`, and `.txt` drafts safely (2 MB limit).
- **Privacy-First & Accessible** — Local-first `localStorage` autosave, zero tracking, WCAG 2.2 AA/AAA contrast, reduced-motion GSAP animations, and one-click **Delete My Data**.

---

## Quick Start

### Docker (Full Stack)

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose up -d --build
```

- **App:** `http://localhost:8080`
- **API:** `http://localhost:8002/api/v1/health`
- **Compiler:** internal Docker network only (no outbound internet)

Run backend unit and live Tectonic ATS tests:

```powershell
docker compose exec -T -e RUN_INTEGRATION=1 api pytest -v backend/app/tests
```

### Frontend Dev Server

```bash
cd frontend
npm install
npm run dev
```

*(Proxies `/api` to `http://127.0.0.1:8002` by default; override with `VITE_API_PROXY_TARGET`.)*

---

## Stack

| Layer | Tech |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, CSS Modules, GSAP |
| API | Python 3.12, FastAPI, Pydantic v2, SQLite (swappable to PostgreSQL) |
| Compiler | Isolated Tectonic 0.17.0 (`--untrusted --only-cached`), `poppler-utils` |

---

## Deployment

- **Frontend (`frontend/`):** Deploy directly on **Vercel** with Root Directory set to `frontend` (`frontend/vercel.json` handles SPA routing and security headers). Set `VITE_API_BASE_URL` to your deployed API URL.
- **API + Compiler (`backend/`, `compiler/`):** Host together on a Docker-capable provider (Railway, Fly.io, Render, or a VPS) keeping `compiler` on a private internal network and mounting a persistent volume at `/data`. Add your Vercel URL to `ALLOWED_ORIGINS`.

---

## Optional AI Patch Assistant

Disabled by default (the app works 100% offline). To enable opt-in RFC 6902 JSON Patch suggestions, set `AI_PROVIDER` (`openai`, `anthropic`, or `openai_compatible`), `AI_API_KEY`, and `AI_MODEL` in `.env`. Every request requires explicit user consent and never generates raw LaTeX.
