from __future__ import annotations

import asyncio
import base64
import os
import re
import shutil
import signal
import tempfile
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from pypdf import PdfReader

MAX_TEX_BYTES = 256 * 1024  # 256 KB
MAX_PDF_EXTRACT_BYTES = 5 * 1024 * 1024  # 5 MB
COMPILE_TIMEOUT_SECONDS = 10.0
EXTRACT_TIMEOUT_SECONDS = 5.0

# Static primitive guard (defense-in-depth alongside Tectonic --untrusted; CVE-2026-105744)
FORBIDDEN_PRIMITIVE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("write18", re.compile(r"\\write18(?![a-zA-Z@])")),
    ("write", re.compile(r"\\write(?![a-zA-Z@])")),
    ("openin", re.compile(r"\\openin(?![a-zA-Z@])")),
    ("openout", re.compile(r"\\openout(?![a-zA-Z@])")),
    ("immediate", re.compile(r"\\immediate(?![a-zA-Z@])")),
    ("read", re.compile(r"\\read(?![a-zA-Z@])")),
    ("closein", re.compile(r"\\closein(?![a-zA-Z@])")),
    ("closeout", re.compile(r"\\closeout(?![a-zA-Z@])")),
    ("XeTeXpicfile", re.compile(r"\\XeTeXpicfile(?![a-zA-Z@])")),
    ("XeTeXpdffile", re.compile(r"\\XeTeXpdffile(?![a-zA-Z@])")),
    ("verbatiminput", re.compile(r"\\verbatiminput(?![a-zA-Z@])")),
    ("catcode", re.compile(r"\\catcode(?![a-zA-Z@])")),
    ("def", re.compile(r"\\(?:g|x|e)?def(?![a-zA-Z@])")),
    ("csname", re.compile(r"\\(?:end)?csname(?![a-zA-Z@])")),
    ("makeatletter", re.compile(r"\\makeatletter(?![a-zA-Z@])")),
    ("special", re.compile(r"\\special(?![a-zA-Z@])")),
    ("include", re.compile(r"\\include(?![a-zA-Z@])")),
    ("includegraphics", re.compile(r"\\includegraphics(?![a-zA-Z@])")),
    ("InputIfFileExists", re.compile(r"\\InputIfFileExists(?![a-zA-Z@])")),
    ("let", re.compile(r"\\(?:future)?let(?![a-zA-Z@])")),
    ("newread", re.compile(r"\\newread(?![a-zA-Z@])")),
    ("newwrite", re.compile(r"\\newwrite(?![a-zA-Z@])")),
    ("scantokens", re.compile(r"\\scantokens(?![a-zA-Z@])")),
    ("directlua", re.compile(r"\\directlua(?![a-zA-Z@])")),
    ("latelua", re.compile(r"\\latelua(?![a-zA-Z@])")),
    ("luaexec", re.compile(r"\\luaexec(?![a-zA-Z@])")),
    ("lstinputlisting", re.compile(r"\\lstinputlisting(?![a-zA-Z@])")),
    ("includepdf", re.compile(r"\\includepdf(?![a-zA-Z@])")),
    ("pdffilesize", re.compile(r"\\pdffilesize(?![a-zA-Z@])")),
    ("pdfmdfivesum", re.compile(r"\\pdfmdfivesum(?![a-zA-Z@])")),
    ("pdfximage", re.compile(r"\\pdfximage(?![a-zA-Z@])")),
    ("pgfimage", re.compile(r"\\pgfimage(?![a-zA-Z@])")),
    ("font", re.compile(r"\\font(?![a-zA-Z@])")),
    ("hex_caret_escape", re.compile(r"\^\^(?:[0-9a-fA-F]{2}|[@-_?])")),
)

INPUT_COMMAND_RE = re.compile(r"\\input\b(?:\s*\{([^}]*)\}|\s+([^\s\\{}]+))?")
ALLOWED_INPUT_TARGETS: frozenset[str] = frozenset({"glyphtounicode"})


def validate_tex_primitives(tex_source: str) -> None:
    if "\x00" in tex_source:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="NUL byte is not allowed in LaTeX source",
        )

    for label, pattern in FORBIDDEN_PRIMITIVE_PATTERNS:
        if pattern.search(tex_source):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Forbidden LaTeX primitive detected: {label}",
            )

    for match in INPUT_COMMAND_RE.finditer(tex_source):
        target = (match.group(1) or match.group(2) or "").strip()
        if (
            not target
            or target not in ALLOWED_INPUT_TARGETS
            or "/" in target
            or "\\" in target
            or ".." in target
            or "~" in target
            or target.startswith("/")
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Forbidden or unsafe \\input target: {target!r}",
            )


class CompileWorkerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tex: str = Field(min_length=1)
    jobName: str = Field(default="resume", pattern=r"^[a-zA-Z0-9_-]{1,40}$")


class CompileWorkerResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pdfBase64: str
    pageCount: int
    compileTimeMs: int
    page2SpillSnippet: str | None = None
    warnings: list[str] = Field(default_factory=list)


class ExtractTextResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    pageCount: int
    wordCount: int
    warnings: list[str] = Field(default_factory=list)


app = FastAPI(title="Isolated Tectonic Compiler Worker", docs_url=None, redoc_url=None)


async def _run_subprocess(
    args: list[str],
    *,
    cwd: str,
    timeout_seconds: float,
) -> tuple[int, bytes, bytes]:
    env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": "/tmp",
        "XDG_CACHE_HOME": os.environ.get("XDG_CACHE_HOME", "/opt/tectonic-cache"),
        "FONTCONFIG_PATH": os.environ.get("FONTCONFIG_PATH", "/etc/fonts"),
        "LANG": "C.UTF-8",
    }
    proc = await asyncio.create_subprocess_exec(
        *args,
        cwd=cwd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=env,
        start_new_session=True,
    )
    try:
        stdout, stderr = await asyncio.wait_for(
            proc.communicate(),
            timeout=timeout_seconds,
        )
        return (proc.returncode or 0), stdout, stderr
    except (asyncio.TimeoutError, asyncio.CancelledError):
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        await proc.wait()
        raise


def _parse_pdfinfo_pages(stdout_text: str) -> int | None:
    for line in stdout_text.splitlines():
        if line.lower().startswith("pages:"):
            raw = line.split(":", 1)[1].strip()
            if raw.isdigit():
                return int(raw)
    return None


@app.get("/health")
async def health() -> dict[str, str]:
    tectonic_path = shutil.which("tectonic")
    pdftotext_path = shutil.which("pdftotext")
    cache_root = Path(os.environ.get("XDG_CACHE_HOME", "/opt/tectonic-cache"))
    cache_dir_exists = (cache_root / "tectonic").is_dir() or (cache_root / "Tectonic").is_dir()
    if not tectonic_path or not pdftotext_path or not cache_dir_exists:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Compiler dependencies or offline cache unavailable",
        )
    return {"status": "ok"}


@app.post("/compile", response_model=CompileWorkerResponse)
async def compile_tex(payload: CompileWorkerRequest) -> CompileWorkerResponse:
    tex_bytes = payload.tex.encode("utf-8")
    if len(tex_bytes) > MAX_TEX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"LaTeX payload exceeds maximum {MAX_TEX_BYTES} bytes",
        )

    validate_tex_primitives(payload.tex)

    started = time.monotonic()
    warnings: list[str] = []
    tmpdir_obj = tempfile.TemporaryDirectory(dir="/tmp", prefix="tectonic_")
    try:
        workdir = Path(tmpdir_obj.name)
        tex_path = workdir / f"{payload.jobName}.tex"
        pdf_path = workdir / f"{payload.jobName}.pdf"
        tex_path.write_bytes(tex_bytes)

        try:
            returncode, stdout, stderr = await _run_subprocess(
                [
                    "tectonic",
                    "--untrusted",
                    "--only-cached",
                    "--chatter",
                    "minimal",
                    "--outdir",
                    str(workdir),
                    str(tex_path),
                ],
                cwd=str(workdir),
                timeout_seconds=COMPILE_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError:
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=f"LaTeX compilation exceeded {COMPILE_TIMEOUT_SECONDS:.0f}s wall-clock limit",
            )

        if returncode != 0 or not pdf_path.is_file():
            err_text = (stderr or stdout).decode("utf-8", errors="replace").strip()
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Tectonic compilation failed: {err_text[:800]}",
            )

        pdf_bytes = pdf_path.read_bytes()
        if not pdf_bytes.startswith(b"%PDF-"):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Compiler produced invalid PDF output",
            )

        page_count = 0
        try:
            reader = PdfReader(str(pdf_path))
            page_count = len(reader.pages)
        except Exception:
            page_count = 0

        if page_count <= 0:
            try:
                info_rc, info_out, _ = await _run_subprocess(
                    ["pdfinfo", str(pdf_path)],
                    cwd=str(workdir),
                    timeout_seconds=EXTRACT_TIMEOUT_SECONDS,
                )
                if info_rc == 0:
                    parsed_pages = _parse_pdfinfo_pages(
                        info_out.decode("utf-8", errors="replace")
                    )
                    if parsed_pages:
                        page_count = parsed_pages
            except asyncio.TimeoutError:
                warnings.append("pdfinfo timed out while reading page count")

        if page_count <= 0:
            page_count = 1
            warnings.append("Unable to determine exact page count; defaulted to 1")

        page2_snippet: str | None = None
        if page_count >= 2:
            warnings.append(
                f"Resume spans {page_count} pages; verify page-2 spill for strict 1-page targets."
            )
            try:
                txt_rc, txt_out, _ = await _run_subprocess(
                    [
                        "pdftotext",
                        "-f",
                        "2",
                        "-l",
                        "2",
                        "-enc",
                        "UTF-8",
                        str(pdf_path),
                        "-",
                    ],
                    cwd=str(workdir),
                    timeout_seconds=EXTRACT_TIMEOUT_SECONDS,
                )
                if txt_rc == 0:
                    raw_spill = txt_out.decode("utf-8", errors="replace")
                    compact_spill = " ".join(raw_spill.split())
                    if compact_spill:
                        page2_snippet = compact_spill[:400]
            except asyncio.TimeoutError:
                warnings.append("pdftotext timed out while inspecting page 2 spill")

        elapsed_ms = max(0, int((time.monotonic() - started) * 1000))
        return CompileWorkerResponse(
            pdfBase64=base64.b64encode(pdf_bytes).decode("ascii"),
            pageCount=page_count,
            compileTimeMs=elapsed_ms,
            page2SpillSnippet=page2_snippet,
            warnings=warnings,
        )
    finally:
        tmpdir_obj.cleanup()


@app.post("/extract-text", response_model=ExtractTextResponse)
async def extract_text(request: Request) -> ExtractTextResponse:
    pdf_bytes = await request.body()
    if not pdf_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Request body is empty",
        )
    if len(pdf_bytes) > MAX_PDF_EXTRACT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"PDF payload exceeds maximum {MAX_PDF_EXTRACT_BYTES} bytes",
        )
    if not pdf_bytes.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid PDF header",
        )

    warnings: list[str] = []
    tmpdir_obj = tempfile.TemporaryDirectory(dir="/tmp", prefix="extract_")
    try:
        workdir = Path(tmpdir_obj.name)
        pdf_path = workdir / "input.pdf"
        pdf_path.write_bytes(pdf_bytes)

        try:
            txt_rc, txt_out, txt_err = await _run_subprocess(
                ["pdftotext", "-enc", "UTF-8", str(pdf_path), "-"],
                cwd=str(workdir),
                timeout_seconds=EXTRACT_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError:
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail="pdftotext timed out",
            )

        if txt_rc != 0:
            err_msg = txt_err.decode("utf-8", errors="replace").strip()
            warnings.append(f"pdftotext exited with status {txt_rc}: {err_msg[:300]}")
            extracted = ""
        else:
            extracted = txt_out.decode("utf-8", errors="replace").strip()

        page_count = 0
        try:
            info_rc, info_out, _ = await _run_subprocess(
                ["pdfinfo", str(pdf_path)],
                cwd=str(workdir),
                timeout_seconds=EXTRACT_TIMEOUT_SECONDS,
            )
            if info_rc == 0:
                parsed = _parse_pdfinfo_pages(info_out.decode("utf-8", errors="replace"))
                if parsed is not None:
                    page_count = parsed
        except asyncio.TimeoutError:
            warnings.append("pdfinfo timed out")

        if page_count <= 0:
            try:
                page_count = len(PdfReader(str(pdf_path)).pages)
            except Exception:
                warnings.append("Could not determine page count from PDF")
                page_count = 0

        if not extracted:
            warnings.append("No extractable text found in PDF")

        words = extracted.split()
        return ExtractTextResponse(
            text=extracted,
            pageCount=page_count,
            wordCount=len(words),
            warnings=warnings,
        )
    finally:
        tmpdir_obj.cleanup()
