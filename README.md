<p align="center">
  <img src="assets/logo-png.png" alt="ResBerry" width="140" />
</p>

<h1 align="center">ResBerry</h1>

<p align="center">
  Privacy-first, ATS-safe LaTeX resume builder with tailored role variants, deterministic 1-page Auto-Fit, and an isolated offline Tectonic compiler.
</p>

<p align="center">
  <a href="https://github.com/ojaswa072/ResBerry/actions/workflows/ci.yml">
    <img src="https://github.com/ojaswa072/ResBerry/actions/workflows/ci.yml/badge.svg" alt="CI status" />
  </a>
  &nbsp;
  <a href="https://resberry-01.up.railway.app"><strong>Live Demo &rarr;</strong></a>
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

## Why ResBerry?

- **ATS-clean text streams:** Standard LaTeX turns `ff`/`fi`/`fl` into ligature glyphs (`eﬀiciency`) that break naive keyword parsers. ResBerry disables common ligatures across all 3 templates and verifies extracted text offline with `pdftotext`.
- **Deterministic 1-page Auto-Fit:** Steps down section gaps, line height, margins, and font size (never below `9.2pt` / `0.35 in`) instead of forcing manual margin guessing.
- **Zero-account, sandboxed compiling:** No sign-up, no tracking pixels, and LaTeX compiles inside a network-isolated, non-root Tectonic `0.17.0` container (`--untrusted --only-cached`).
- **One master resume, many variants:** Toggle, rename, or reorder sections and bullets per job without duplicating your history.

## Features

- **9-Step Guided Editor** — Single full-name field, inline Markdown (`**bold**`, `*italic*`, links), drag-and-drop plus keyboard Move Up / Down reordering, and a 60 fps live HTML preview.
- **3 ATS-Safe Templates & 12 Fonts** — Single-column layouts (`Universal ATS`, `Compact Tech`, `Classic Serif`) with `Lato`, `Roboto`, `Open Sans`, `EB Garamond 12`, `TeX Gyre`, `Carlito`, `Caladea`, `Liberation Sans`, and `Latin Modern`.
- **Built-in ATS Audit & Safe Imports** — Run offline `pdftotext` checks with job description keyword matching, or import `.pdf`, `.tex`, and `.txt` drafts safely (2 MB limit).
- **Accessible & Local-First** — `localStorage` autosave, `HttpOnly; SameSite=Lax` workspace cookies, WCAG 2.2 AA/AAA contrast, reduced-motion GSAP animations, and one-click **Delete My Data**.

---

## Quick Start

### Docker Compose (Full Stack)

**PowerShell:**

```powershell
git clone https://github.com/ojaswa072/ResBerry.git
Set-Location ResBerry
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose up -d --build
```

**macOS / Linux:**

```bash
git clone https://github.com/ojaswa072/ResBerry.git
cd ResBerry
cp -n .env.example .env || true
docker compose up -d --build
```

| Service | Local URL | Notes |
| --- | --- | --- |
| Frontend (`nginx`) | `http://localhost:8080` | Serves SPA and proxies `/api/` to `http://api:8000` |
| API (`FastAPI`) | `http://localhost:8002/api/v1/health` | Host port `8002` maps to container port `8000` |
| Compiler (`Tectonic`) | Internal only (`8001/tcp`) | Isolated on `internal: true` Docker network (no outbound internet) |

Run the unit suite and live Tectonic ATS extraction tests:

```bash
docker compose exec -T -e RUN_INTEGRATION=1 api pytest -v backend/app/tests
```

### Frontend Dev Server

```bash
cd frontend
npm install
npm run dev
```

Runs on `http://localhost:5173` and proxies `/api` to `http://127.0.0.1:8002` by default (override with `VITE_API_PROXY_TARGET` if your API runs on another port).

---

## Architecture & Stack

| Layer | Tech |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, CSS Modules, GSAP, unprivileged Nginx |
| API | Python 3.12, FastAPI, Pydantic v2, SQLite (WAL mode, swappable to PostgreSQL) |
| Compiler | Isolated Tectonic 0.17.0 (`--untrusted --only-cached`), `poppler-utils` |

### Security Model

- **Sandboxed compilation:** `compiler` runs as non-root UID `10001` with `read_only: true`, `cap_drop: ALL`, `no-new-privileges:true`, CPU/memory/PID caps, and zero outbound network access.
- **Defense in depth:** User text is single-pass LaTeX-escaped; renderer and compiler both reject dangerous primitives (`\write18`, `\openin`, `\openout`, `\immediate`, `\catcode`, `\def`, `\csname`, unsafe `\input`/`\includegraphics` paths).
- **Private API surface:** Only `frontend` is exposed publicly; same-origin `/api/` proxying keeps `HttpOnly` workspace cookies working while keeping `api` and `compiler` private.
- **Bounded storage:** `PDF_CACHE_MAX_BYTES` (default `350 MB`) prunes least-recently-used cached PDFs automatically so persistent volumes stay within free-tier quotas.

---

## Deployment (Railway)

Live demo (best-effort single instance): **[resberry-01.up.railway.app](https://resberry-01.up.railway.app)**

> For heavy or team usage, self-host with Docker Compose — the public demo runs without per-IP compile rate limiting on a single container stack.

Deploy all 3 services inside one Railway project from the same repository, and name the services **`compiler`**, **`api`**, and **`frontend`** so `*.railway.internal` hostnames resolve automatically. Deploy in order (`compiler` → `api` → `frontend`), then update `ALLOWED_ORIGINS` on `api` and redeploy.

#### 1. `compiler` (private only)
- **Root Directory:** `compiler`
- **Public Domain:** Disabled
- **Volume:** None
- **Variables:** `PORT=8001` *(do **not** set `RAILWAY_RUN_UID`; keep UID `10001`)*

#### 2. `api` (private only)
- **Root Directory:** `backend`
- **Public Domain:** Disabled
- **Volume:** Mount at `/data`
- **Healthcheck Path:** `/api/v1/health` *(set in Railway Dashboard — legacy `railway.json` sunsets Jan 1, 2027)*
- **Variables:**

```env
PORT=8000
RAILWAY_RUN_UID=0
RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=0
COMPILER_URL=http://compiler.railway.internal:8001
DATABASE_URL=sqlite:////data/resume_builder.db
PDF_CACHE_DIR=/data/pdf_cache
PDF_CACHE_MAX_BYTES=350000000
ALLOWED_ORIGINS=https://<your-frontend-domain>
```

*(`RAILWAY_RUN_UID=0` lets `backend/entrypoint.sh` `chown` Railway's root-mounted `/data` volume at startup, then drop privileges to UID `10002` before exec'ing `uvicorn`.)*

#### 3. `frontend` (public)
- **Root Directory:** `frontend`
- **Public Domain:** Enabled (target port `8080`)
- **Variables:**

```env
PORT=8080
API_UPSTREAM=http://api.railway.internal:8000
```

After generating the `frontend` domain, copy its `https://...` URL (no trailing slash) into `ALLOWED_ORIGINS` on `api` and redeploy `api`.

> **Splitting frontend onto Vercel?** `frontend/vercel.json` is included for SPA routing and headers, but note that `rw_workspace` is an `HttpOnly; SameSite=Lax` cookie. A cross-origin Vercel → Railway setup will not send that cookie reliably unless you proxy `/api/` same-origin (or reconfigure cookie/token auth).

---

## Optional AI Patch Assistant

Disabled by default — ResBerry works 100% offline without an API key. To enable opt-in RFC 6902 JSON Patch suggestions, set `AI_PROVIDER` (`openai`, `anthropic`, or `openai_compatible`), `AI_API_KEY`, `AI_MODEL` (and optional `AI_BASE_URL`) on `api`. Every request requires explicit user consent and never generates raw LaTeX.
