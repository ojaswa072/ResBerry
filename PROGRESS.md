# Project Progress — ATS-Safe LaTeX Resume Builder

## Audit & Verification Status
All three containerized services (`compiler`, `api`, `frontend`), backend unit tests, live Tectonic ATS extraction tests across all 3 templates and all 12 allowlisted fonts, security primitive blocks, SHA-256 disk caching, `ETag` `304`, Auto-Fit, and `DELETE /workspace` cleanup are verified on Windows / Docker Desktop (Linux containers).

- [x] **Infra & Docker Hardening** — `compiler` on `internal: true` network only, non-root UID `10001`, `read_only: true`, `tmpfs /tmp`, `cap_drop: ALL`, `no-new-privileges:true`, memory/CPU/PID limits; `api` mapped to host port `8002:8000` (avoiding `8000` conflict) with persistent `PDF_CACHE_DIR=/data/pdf_cache`; `frontend` unprivileged nginx on `8080:8080` (`read_only: true`) proxying `/api/` to `http://api:8000`.
- [x] **Isolated Tectonic 0.17.0 Compiler Worker** — Fixed Dockerfile heredoc via [warmup.tex](compiler/warmup.tex), switched to static `musl` release binaries (`x86_64` / `aarch64`) to fix Debian Bookworm glibc mismatch, added `parskip` and full macro set to offline cache warm-up, fixed lowercase `/opt/tectonic-cache/tectonic` healthcheck casing, expanded static primitive blocklist, and added `CancelledError` process-group kill.
- [x] **LaTeX Pipeline & Backend API** — Replaced recursive `JsonValue` alias with `pydantic.JsonValue` (fixed Pydantic 2.10.4 `RecursionError`), added `[Ligatures={TeX,NoCommon}]` to all 3 templates and bumped `TEMPLATE_VERSION` to `2025.05.2` (eliminating `ﬀ`/`ﬃ`/`ﬂ` ligatures in `pdftotext`), fixed `\MakeUppercase` in `universal_ats.tex.j2`, aligned `/meta/options` template IDs with `TemplateId`, tightened `ats_check` email/whitespace verification, hardened `ai_editor.py`, `importer.py`, and `db.py` cleanup path validation.
- [x] **Frontend TypeScript, Accessibility & UX** — Added `src/vite-env.d.ts`, fixed CSS custom property typing in `HtmlPreview.tsx`, updated Vite dev proxy default to `http://127.0.0.1:8002`, added `toCompilableProfile` draft sanitization, preserved `variants` on JSON backup import, prevented Auto-Fit warning clobber after 650 ms, fixed `targetPages: "auto"` handling, fixed duplicate DOM IDs via `useId()`, added keyboard tab navigation and focus trapping in the delete confirmation dialog, added `:focus-within` on the `.json` file label, fixed comma typing in skill inputs, and disambiguated button accessible names.
- [x] **Civic-Grid Redesign, Home Page (`/`) & GSAP** — Added History API routing (`/`, `/editor?step=<id>`, `/variants`, `/style`), `SiteHeader`/`SiteFooter`/`HomePage` with original editorial SVG pipeline, `tokens.css` civic-grid palette (`#FFFFFF`, `#000000`, `#00B5EE`, `#EBC0C1`, `#FFD400`, `#0070C9`, `#4CD964`, `#FF5A36`, `#D8DCE0`), `0px` corners, collapsed `2px` borders, `useGSAP` + `gsap.matchMedia()` reduced-motion animations across every route/step/modal, 4 additional popular fonts (`Lato`, `Roboto`, `Open Sans`, `EB Garamond` — 12 total), `.gitignore`, and `frontend/vercel.json`.

## Verified PowerShell Commands

```powershell
# Build all three images
docker compose --progress=plain build

# Start stack and wait for healthchecks (api on 8002, frontend on 8080)
docker compose up -d --wait

# Check container status and health
docker compose ps
curl.exe http://localhost:8002/api/v1/health
curl.exe http://localhost:8080/api/v1/health

# Run backend unit + live Tectonic ATS integration tests
docker compose exec -T -e RUN_INTEGRATION=1 api pytest -v backend/app/tests

# Stop stack (keeps api_data volume)
docker compose down
```
