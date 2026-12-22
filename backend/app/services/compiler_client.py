from __future__ import annotations

import base64
import hashlib
import json
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import httpx

from backend.app.config import Settings
from backend.app.db import PdfCacheEntry, WorkspaceRepository
from backend.app.latex.renderer import TEMPLATE_VERSION, render_resume_tex
from backend.app.schemas import MasterProfile, ResumeVariant, ThemeConfig

SHA256_RE = re.compile(r"^[0-9a-f]{64}$")


class CompilerClientError(RuntimeError):
    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass(frozen=True)
class CompileArtifact:
    sha256: str
    etag: str
    pdf_bytes: bytes
    page_count: int
    compile_time_ms: int
    cache_hit: bool
    page2_spill_snippet: str | None
    warnings: list[str]
    tex_source: str | None


@dataclass(frozen=True)
class ExtractTextResult:
    text: str
    page_count: int
    word_count: int
    warnings: list[str]


def compute_compile_sha256(
    profile: MasterProfile,
    variant: ResumeVariant | None,
    theme: ThemeConfig,
) -> str:
    canonical_profile_payload = {
        "profile": profile.model_dump(mode="json", exclude={"updatedAt"}),
        "variant": (
            variant.model_dump(mode="json", exclude={"updatedAt"})
            if variant is not None
            else None
        ),
    }
    canonical_json = json.dumps(
        canonical_profile_payload,
        sort_keys=True,
        separators=(",", ":"),
    )
    theme_json = json.dumps(
        theme.model_dump(mode="json"),
        sort_keys=True,
        separators=(",", ":"),
    )
    material = f"{canonical_json}|{theme_json}|{TEMPLATE_VERSION}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def _utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _cache_file_path(cache_dir: str, sha256: str) -> Path:
    if not SHA256_RE.fullmatch(sha256):
        raise ValueError("Invalid SHA-256 digest")
    base = Path(cache_dir)
    base.mkdir(parents=True, exist_ok=True)
    return base / f"{sha256}.pdf"


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    tmp_path = target.with_name(f".{target.name}.{os.getpid()}.tmp")
    try:
        tmp_path.write_bytes(data)
        tmp_path.replace(target)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


class CompilerClient:
    def __init__(
        self,
        *,
        settings: Settings,
        repository: WorkspaceRepository,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self._settings = settings
        self._repo = repository
        self._external_client = http_client

    async def _post(
        self,
        path: str,
        *,
        json_body: dict[str, object] | None = None,
        content_bytes: bytes | None = None,
        headers: dict[str, str] | None = None,
    ) -> httpx.Response:
        url = f"{self._settings.compiler_url.rstrip('/')}{path}"
        timeout = httpx.Timeout(self._settings.compiler_timeout_seconds)
        if self._external_client is not None:
            return await self._external_client.post(
                url,
                json=json_body,
                content=content_bytes,
                headers=headers,
                timeout=timeout,
            )
        async with httpx.AsyncClient(timeout=timeout) as client:
            return await client.post(
                url,
                json=json_body,
                content=content_bytes,
                headers=headers,
            )

    def get_cached_pdf(self, sha256: str) -> tuple[bytes, PdfCacheEntry, str] | None:
        if not SHA256_RE.fullmatch(sha256):
            return None
        entry = self._repo.get_pdf_cache(sha256)
        if entry is None:
            return None
        path = Path(entry.file_path)
        if not path.is_file():
            return None
        pdf_bytes = path.read_bytes()
        if not pdf_bytes.startswith(b"%PDF-"):
            return None
        self._repo.touch_pdf_cache(sha256)
        return pdf_bytes, entry, f'"{sha256}"'

    async def compile_resume(
        self,
        *,
        profile: MasterProfile,
        variant: ResumeVariant | None,
        theme: ThemeConfig,
        include_tex: bool = False,
        workspace_token: str | None = None,
    ) -> CompileArtifact:
        sha256 = compute_compile_sha256(profile, variant, theme)
        etag = f'"{sha256}"'
        cache_path = _cache_file_path(self._settings.pdf_cache_dir, sha256)

        cached_entry = self._repo.get_pdf_cache(sha256)
        if cached_entry is not None and Path(cached_entry.file_path).is_file():
            pdf_bytes = Path(cached_entry.file_path).read_bytes()
            if pdf_bytes.startswith(b"%PDF-"):
                self._repo.touch_pdf_cache(sha256, workspace_token=workspace_token)
                tex_source = (
                    render_resume_tex(profile, variant, theme) if include_tex else None
                )
                warnings: list[str] = []
                if cached_entry.page_count >= 2:
                    warnings.append(
                        f"Resume spans {cached_entry.page_count} pages; verify page-2 spill for strict 1-page targets."
                    )
                return CompileArtifact(
                    sha256=sha256,
                    etag=etag,
                    pdf_bytes=pdf_bytes,
                    page_count=cached_entry.page_count,
                    compile_time_ms=0,
                    cache_hit=True,
                    page2_spill_snippet=cached_entry.spill_snippet,
                    warnings=warnings,
                    tex_source=tex_source,
                )

        tex_source = render_resume_tex(profile, variant, theme)

        try:
            response = await self._post(
                "/compile",
                json_body={"tex": tex_source, "jobName": "resume"},
            )
        except httpx.HTTPError as exc:
            raise CompilerClientError(
                502,
                f"Compiler worker unreachable: {exc}",
            ) from exc

        if response.status_code != 200:
            detail = "LaTeX compilation failed"
            try:
                err_json = response.json()
                if isinstance(err_json, dict) and isinstance(err_json.get("detail"), str):
                    detail = err_json["detail"]
            except ValueError:
                detail = response.text[:400] or detail
            raise CompilerClientError(response.status_code, detail)

        data = response.json()
        pdf_bytes = base64.b64decode(data["pdfBase64"])
        if not pdf_bytes.startswith(b"%PDF-"):
            raise CompilerClientError(502, "Compiler returned invalid PDF bytes")

        _atomic_write_bytes(cache_path, pdf_bytes)
        now = _utcnow_iso()
        page_count = int(data["pageCount"])
        spill_snippet = data.get("page2SpillSnippet")
        warnings_list = [str(w) for w in data.get("warnings", [])]

        self._repo.put_pdf_cache(
            PdfCacheEntry(
                sha256=sha256,
                file_path=str(cache_path),
                page_count=page_count,
                spill_snippet=spill_snippet,
                byte_size=len(pdf_bytes),
                created_at=now,
                last_accessed_at=now,
            ),
            workspace_token=workspace_token,
        )
        self._repo.prune_pdf_cache(self._settings.pdf_cache_max_bytes)

        return CompileArtifact(
            sha256=sha256,
            etag=etag,
            pdf_bytes=pdf_bytes,
            page_count=page_count,
            compile_time_ms=int(data["compileTimeMs"]),
            cache_hit=False,
            page2_spill_snippet=spill_snippet,
            warnings=warnings_list,
            tex_source=tex_source if include_tex else None,
        )

    async def extract_pdf_text(self, pdf_bytes: bytes) -> ExtractTextResult:
        try:
            response = await self._post(
                "/extract-text",
                content_bytes=pdf_bytes,
                headers={"Content-Type": "application/pdf"},
            )
        except httpx.HTTPError as exc:
            raise CompilerClientError(
                502,
                f"Compiler text extractor unreachable: {exc}",
            ) from exc

        if response.status_code != 200:
            detail = "PDF text extraction failed"
            try:
                err_json = response.json()
                if isinstance(err_json, dict) and isinstance(err_json.get("detail"), str):
                    detail = err_json["detail"]
            except ValueError:
                detail = response.text[:400] or detail
            raise CompilerClientError(response.status_code, detail)

        data = response.json()
        return ExtractTextResult(
            text=str(data.get("text", "")),
            page_count=int(data.get("pageCount", 0)),
            word_count=int(data.get("wordCount", 0)),
            warnings=[str(w) for w in data.get("warnings", [])],
        )
