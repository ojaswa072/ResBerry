from __future__ import annotations

import re
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field

from backend.app.config import (
    ALLOWED_FONTS,
    ALLOWED_HEADING_COLORS,
    ALLOWED_TEXT_COLORS,
    FONT_SIZE_PT_BOUNDS,
    LINE_HEIGHT_BOUNDS,
    MARGIN_IN_BOUNDS,
    SECTION_GAP_PT_BOUNDS,
    Settings,
    get_settings,
)
from backend.app.db import (
    WorkspaceRepository,
    create_repository,
    validate_workspace_token,
)
from backend.app.latex.renderer import UnsafeLatexError, render_resume_tex
from backend.app.latex.sanitizer import sanitize_filename
from backend.app.schemas import (
    AiPatchRequest,
    AtsCategory,
    AtsCheckItem,
    AtsCheckRequest,
    AtsCheckResponse,
    AtsGrade,
    CompileRequest,
    JsonPatchOperation,
    JsonValue,
    MasterProfile,
    ResumeVariant,
    Snapshot,
    ThemeConfig,
)
from backend.app.services.ai_editor import (
    AiConsentRequiredError,
    AiNotConfiguredError,
    DisallowedPatchError,
    apply_and_validate_patches,
    generate_ai_patch,
)
from backend.app.services.autofit import run_autofit
from backend.app.services.compiler_client import (
    SHA256_RE,
    CompilerClient,
    CompilerClientError,
)
from backend.app.services.importer import parse_resume_upload

WORKSPACE_COOKIE_NAME = "rw_workspace"


class WorkspacePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: MasterProfile
    variants: list[ResumeVariant] = Field(default_factory=list, max_length=25)
    activeVariantId: str | None = Field(default=None, max_length=64)
    theme: ThemeConfig = Field(default_factory=ThemeConfig)


class WorkspaceResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exists: bool
    profile: MasterProfile
    variants: list[ResumeVariant]
    activeVariantId: str | None
    theme: ThemeConfig
    snapshots: list[Snapshot] = Field(default_factory=list)


class DeleteWorkspaceResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    deletedWorkspaces: int
    deletedSnapshots: int
    deletedPdfCacheRows: int
    deletedPdfFiles: int


class CompileApiResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sha256: str
    pageCount: int
    pdfUrl: str
    cached: bool
    cacheHit: bool
    compileTimeMs: int
    warnings: list[str] = Field(default_factory=list)
    texSource: str | None = None
    page2SpillSnippet: str | None = None
    adjustedTheme: ThemeConfig | None = None
    overflowing: bool = False
    underfill: bool = False
    page2LineCount: int | None = None
    iterations: int = 1


class CreateSnapshotRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=120)
    profile: MasterProfile
    variant: ResumeVariant | None = None
    theme: ThemeConfig = Field(default_factory=ThemeConfig)


class ImportResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: MasterProfile
    warnings: list[str]
    detectedFormat: str


class PatchDiffOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    op: str
    path: str
    before: JsonValue
    after: JsonValue
    description: str


class AiPatchApiResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: str
    model: str
    summary: str
    patches: list[JsonPatchOperation]
    diffs: list[PatchDiffOut]
    patchedProfile: MasterProfile
    patchedVariant: ResumeVariant | None = None
    warnings: list[str] = Field(default_factory=list)


class ApplyPatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: MasterProfile
    variant: ResumeVariant | None = None
    patches: list[JsonPatchOperation]


class ApplyPatchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: MasterProfile
    variant: ResumeVariant | None = None
    diffs: list[PatchDiffOut]


def _default_starter_profile() -> MasterProfile:
    return MasterProfile(
        id="prof_starter",
        fullName="Alex Rivera",
        headline="Software Engineer",
        email="alex.rivera@example.com",
        sections=[],
    )


def _extract_or_issue_token(request: Request, response: Response, *, create_if_missing: bool) -> str | None:
    raw = request.headers.get("X-Workspace-Token") or request.cookies.get(WORKSPACE_COOKIE_NAME)
    if raw:
        try:
            return validate_workspace_token(raw)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc

    if not create_if_missing:
        return None

    token = secrets.token_urlsafe(32)
    response.set_cookie(
        key=WORKSPACE_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        path="/",
    )
    return token


def create_app(
    *,
    settings: Settings | None = None,
    repository: WorkspaceRepository | None = None,
    compiler_client: CompilerClient | None = None,
) -> FastAPI:
    app_settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        repo = repository or create_repository(app_settings)
        client = compiler_client or CompilerClient(settings=app_settings, repository=repo)
        application.state.settings = app_settings
        application.state.repository = repo
        application.state.compiler_client = client
        try:
            yield
        finally:
            close_fn = getattr(repo, "close", None)
            if callable(close_fn) and repository is None:
                close_fn()

    application = FastAPI(
        title=app_settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Workspace-Token", "If-None-Match"],
        expose_headers=["ETag", "Content-Disposition"],
    )

    def get_repo(request: Request) -> WorkspaceRepository:
        return request.app.state.repository  # type: ignore[no-any-return]

    def get_cfg(request: Request) -> Settings:
        return request.app.state.settings  # type: ignore[no-any-return]

    def get_compiler(request: Request) -> CompilerClient:
        return request.app.state.compiler_client  # type: ignore[no-any-return]

    prefix = app_settings.api_prefix

    @application.get(f"{prefix}/health")
    def health(cfg: Settings = Depends(get_cfg)) -> dict[str, object]:
        return {
            "status": "ok",
            "aiEnabled": cfg.ai_enabled,
        }

    @application.get(f"{prefix}/meta/options")
    def meta_options(cfg: Settings = Depends(get_cfg)) -> dict[str, object]:
        return {
            "templates": [
                {"id": "classic", "label": "Universal ATS (Single Column)"},
                {"id": "modern_minimal", "label": "Compact Tech"},
                {"id": "executive", "label": "Classic Serif"},
            ],
            "legacyTemplateAliases": ["universal_ats", "compact_tech", "classic_serif"],
            "fonts": [
                {
                    "id": f.id,
                    "label": f.label,
                    "category": f.category,
                }
                for f in ALLOWED_FONTS
            ],
            "textColors": [
                {
                    "hex": c.hex,
                    "label": c.label,
                    "contrastOnWhite": c.contrast_on_white,
                }
                for c in ALLOWED_TEXT_COLORS
            ],
            "headingColors": [
                {
                    "hex": c.hex,
                    "label": c.label,
                    "contrastOnWhite": c.contrast_on_white,
                }
                for c in ALLOWED_HEADING_COLORS
            ],
            "bounds": {
                "fontSizePt": list(FONT_SIZE_PT_BOUNDS),
                "lineHeight": list(LINE_HEIGHT_BOUNDS),
                "marginsIn": list(MARGIN_IN_BOUNDS),
                "sectionGapPt": list(SECTION_GAP_PT_BOUNDS),
            },
            "aiEnabled": cfg.ai_enabled,
            "maxUploadBytes": cfg.max_upload_bytes,
        }

    @application.get(f"{prefix}/workspace", response_model=WorkspaceResponse)
    def get_workspace(
        request: Request,
        response: Response,
        repo: WorkspaceRepository = Depends(get_repo),
    ) -> WorkspaceResponse:
        token = _extract_or_issue_token(request, response, create_if_missing=True)
        assert token is not None
        record = repo.get_workspace(token)
        if record is None:
            return WorkspaceResponse(
                exists=False,
                profile=_default_starter_profile(),
                variants=[],
                activeVariantId=None,
                theme=ThemeConfig(),
                snapshots=[],
            )
        return WorkspaceResponse(
            exists=True,
            profile=record.profile,
            variants=record.variants,
            activeVariantId=record.active_variant_id,
            theme=record.theme,
            snapshots=repo.list_snapshots(token),
        )

    @application.put(f"{prefix}/workspace", response_model=WorkspaceResponse)
    def put_workspace(
        payload: WorkspacePayload,
        request: Request,
        response: Response,
        repo: WorkspaceRepository = Depends(get_repo),
    ) -> WorkspaceResponse:
        token = _extract_or_issue_token(request, response, create_if_missing=True)
        assert token is not None
        record = repo.upsert_workspace(
            token=token,
            profile=payload.profile,
            variants=payload.variants,
            active_variant_id=payload.activeVariantId,
            theme=payload.theme,
        )
        return WorkspaceResponse(
            exists=True,
            profile=record.profile,
            variants=record.variants,
            activeVariantId=record.active_variant_id,
            theme=record.theme,
            snapshots=repo.list_snapshots(token),
        )

    @application.delete(f"{prefix}/workspace", response_model=DeleteWorkspaceResponse)
    def delete_workspace(
        request: Request,
        response: Response,
        repo: WorkspaceRepository = Depends(get_repo),
    ) -> DeleteWorkspaceResponse:
        token = _extract_or_issue_token(request, response, create_if_missing=False)
        response.delete_cookie(WORKSPACE_COOKIE_NAME, path="/")
        if token is None:
            return DeleteWorkspaceResponse(
                deletedWorkspaces=0,
                deletedSnapshots=0,
                deletedPdfCacheRows=0,
                deletedPdfFiles=0,
            )
        res = repo.delete_workspace_data(token)
        return DeleteWorkspaceResponse(
            deletedWorkspaces=res.deleted_workspaces,
            deletedSnapshots=res.deleted_snapshots,
            deletedPdfCacheRows=res.deleted_pdf_cache_rows,
            deletedPdfFiles=res.deleted_pdf_files,
        )

    @application.post(f"{prefix}/compile", response_model=CompileApiResponse)
    async def compile_resume_endpoint(
        payload: CompileRequest,
        request: Request,
        response: Response,
        autofit: bool = Query(default=False),
        target_pages: Literal["1", "2"] = Query(default="1"),
        compiler: CompilerClient = Depends(get_compiler),
    ) -> CompileApiResponse:
        token = _extract_or_issue_token(request, response, create_if_missing=False)
        try:
            if autofit:
                af = await run_autofit(
                    compiler_client=compiler,
                    profile=payload.profile,
                    variant=payload.variant,
                    theme=payload.theme,
                    target_pages=target_pages,
                    include_tex=payload.includeTex,
                    workspace_token=token,
                )
                art = af.compile_artifact
                response.headers["ETag"] = art.etag
                return CompileApiResponse(
                    sha256=art.sha256,
                    pageCount=art.page_count,
                    pdfUrl=f"{prefix}/artifacts/{art.sha256}.pdf",
                    cached=art.cache_hit,
                    cacheHit=art.cache_hit,
                    compileTimeMs=art.compile_time_ms,
                    warnings=af.warnings,
                    texSource=art.tex_source,
                    page2SpillSnippet=af.spill_snippet,
                    adjustedTheme=af.adjusted_theme,
                    overflowing=af.overflowing,
                    underfill=af.underfill,
                    page2LineCount=af.page2_line_count,
                    iterations=af.iterations,
                )

            art = await compiler.compile_resume(
                profile=payload.profile,
                variant=payload.variant,
                theme=payload.theme,
                include_tex=payload.includeTex,
                workspace_token=token,
            )
            response.headers["ETag"] = art.etag
            return CompileApiResponse(
                sha256=art.sha256,
                pageCount=art.page_count,
                pdfUrl=f"{prefix}/artifacts/{art.sha256}.pdf",
                cached=art.cache_hit,
                cacheHit=art.cache_hit,
                compileTimeMs=art.compile_time_ms,
                warnings=art.warnings,
                texSource=art.tex_source,
                page2SpillSnippet=art.page2_spill_snippet,
            )
        except UnsafeLatexError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except CompilerClientError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    @application.get(f"{prefix}/artifacts/{{sha256}}.pdf")
    def get_artifact_pdf(
        sha256: str,
        request: Request,
        compiler: CompilerClient = Depends(get_compiler),
    ) -> Response:
        if not SHA256_RE.fullmatch(sha256):
            raise HTTPException(status_code=400, detail="Invalid artifact hash")

        cached = compiler.get_cached_pdf(sha256)
        if cached is None:
            raise HTTPException(status_code=404, detail="PDF artifact not found")

        pdf_bytes, _, etag = cached
        if_none_match = request.headers.get("If-None-Match", "").strip()
        if if_none_match and (if_none_match == etag or if_none_match == f"W/{etag}"):
            return Response(
                status_code=status.HTTP_304_NOT_MODIFIED,
                headers={
                    "ETag": etag,
                    "Cache-Control": "private, max-age=3600",
                },
            )

        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "ETag": etag,
                "Cache-Control": "private, max-age=3600",
                "Content-Disposition": 'inline; filename="resume.pdf"',
            },
        )

    @application.post(f"{prefix}/export/tex")
    def export_tex(payload: CompileRequest) -> Response:
        try:
            tex_source = render_resume_tex(
                payload.profile,
                payload.variant,
                payload.theme,
            )
        except (UnsafeLatexError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        safe_name = sanitize_filename(
            f"{payload.profile.fullName}-resume",
            default="resume",
            extension="tex",
        )
        return Response(
            content=tex_source,
            media_type="application/x-tex; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{safe_name}"',
            },
        )

    @application.post(f"{prefix}/ats-check", response_model=AtsCheckResponse)
    async def ats_check(
        payload: AtsCheckRequest,
        request: Request,
        response: Response,
        compiler: CompilerClient = Depends(get_compiler),
    ) -> AtsCheckResponse:
        token = _extract_or_issue_token(request, response, create_if_missing=False)
        try:
            artifact = await compiler.compile_resume(
                profile=payload.profile,
                variant=payload.variant,
                theme=payload.theme,
                workspace_token=token,
            )
            extracted = await compiler.extract_pdf_text(artifact.pdf_bytes)
        except (UnsafeLatexError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except CompilerClientError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

        text = extracted.text
        lower_text = text.lower()
        compact_lower_text = " ".join(lower_text.split())
        checks: list[AtsCheckItem] = []
        score = 100

        def add_check(
            *,
            cid: str,
            category: AtsCategory,
            severity: Literal["pass", "info", "warning", "critical"],
            title: str,
            detail: str,
            penalty: int = 0,
        ) -> None:
            nonlocal score
            score = max(0, score - penalty)
            checks.append(
                AtsCheckItem(
                    id=cid,
                    category=category,
                    severity=severity,
                    title=title,
                    detail=detail,
                )
            )

        has_replacement = "\ufffd" in text
        extraction_ok = bool(text.strip()) and not has_replacement
        if not text.strip():
            add_check(
                cid="pdf_text_empty",
                category="parsing",
                severity="critical",
                title="PDF text layer unreadable",
                detail="pdftotext extracted no characters from the compiled PDF.",
                penalty=45,
            )
        elif has_replacement:
            add_check(
                cid="pdf_garbled_glyphs",
                category="parsing",
                severity="critical",
                title="Garbled glyph / replacement characters",
                detail="Detected Unicode replacement character (U+FFFD) in extracted PDF text.",
                penalty=25,
            )
        else:
            add_check(
                cid="pdf_text_clean",
                category="parsing",
                severity="pass",
                title="Clean single-column PDF text stream",
                detail="pdftotext extracted readable UTF-8 text without replacement characters.",
            )

        if " ".join(payload.profile.fullName.lower().split()) in compact_lower_text:
            add_check(
                cid="name_present",
                category="structure",
                severity="pass",
                title="Candidate name detected",
                detail=f"Found '{payload.profile.fullName}' in extracted PDF text.",
            )
        else:
            add_check(
                cid="name_missing",
                category="structure",
                severity="warning",
                title="Candidate name missing in extracted text",
                detail="Verify fullName is not obstructed or truncated.",
                penalty=10,
            )

        if payload.profile.email and payload.profile.email.lower() in lower_text:
            add_check(
                cid="contact_email",
                category="structure",
                severity="pass",
                title="Email address detected",
                detail="Found email address in extracted PDF text.",
            )
        elif payload.profile.email:
            add_check(
                cid="contact_email_unextracted",
                category="structure",
                severity="warning",
                title="Email address missing in extracted text",
                detail="Email is set in profile, but pdftotext did not recover it.",
                penalty=10,
            )
        else:
            add_check(
                cid="contact_email_missing",
                category="structure",
                severity="warning",
                title="Email address missing",
                detail="Add an email address in Contact & Basics.",
                penalty=10,
            )

        hidden_secs = set(payload.variant.hiddenSectionIds) if payload.variant else set()
        visible_kinds = {
            s.kind for s in payload.profile.sections if s.id not in hidden_secs
        }
        if "experience" in visible_kinds or "projects" in visible_kinds:
            add_check(
                cid="core_experience",
                category="structure",
                severity="pass",
                title="Experience/Projects section present",
                detail="Core work or project history is visible.",
            )
        else:
            add_check(
                cid="core_experience_missing",
                category="structure",
                severity="warning",
                title="No Experience or Projects section visible",
                detail="Most ATS pipelines expect Experience or Projects.",
                penalty=12,
            )

        if "skills" in visible_kinds:
            add_check(
                cid="skills_present",
                category="structure",
                severity="pass",
                title="Skills section present",
                detail="Dedicated Skills section helps keyword indexing.",
            )
        else:
            add_check(
                cid="skills_missing",
                category="structure",
                severity="info",
                title="No dedicated Skills section",
                detail="Adding categorized Skills improves ATS keyword recall.",
                penalty=5,
            )

        if artifact.page_count <= 2:
            add_check(
                cid="page_length",
                category="formatting",
                severity="pass",
                title=f"Concise length ({artifact.page_count} page{'s' if artifact.page_count > 1 else ''})",
                detail="Page count is within typical 1-2 page ATS expectations.",
            )
        else:
            add_check(
                cid="page_length_long",
                category="formatting",
                severity="warning",
                title=f"Resume is {artifact.page_count} pages",
                detail="Consider hiding older entries or running Autofit.",
                penalty=10,
            )

        keywords_matched: list[str] = []
        keywords_missing: list[str] = []
        if payload.jobDescription and payload.jobDescription.strip():
            tokens = re.findall(r"[A-Za-z][A-Za-z0-9+#.-]{2,}", payload.jobDescription)
            stopwords = {
                "the", "and", "for", "with", "that", "this", "from", "you", "your",
                "are", "will", "have", "has", "our", "work", "team", "role", "years",
                "experience", "ability", "strong", "skills", "using", "about",
            }
            freq: dict[str, int] = {}
            canonical: dict[str, str] = {}
            for tok in tokens:
                low = tok.lower()
                if low in stopwords:
                    continue
                freq[low] = freq.get(low, 0) + 1
                canonical.setdefault(low, tok)

            top_keywords = sorted(freq.keys(), key=lambda k: (-freq[k], k))[:25]
            for kw in top_keywords:
                if kw in lower_text:
                    keywords_matched.append(canonical[kw])
                else:
                    keywords_missing.append(canonical[kw])

            if top_keywords:
                ratio = len(keywords_matched) / len(top_keywords)
                if ratio < 0.35:
                    add_check(
                        cid="jd_match_low",
                        category="content",
                        severity="warning",
                        title="Low job description keyword coverage",
                        detail=f"Matched {len(keywords_matched)} of {len(top_keywords)} extracted JD terms.",
                        penalty=15,
                    )
                else:
                    add_check(
                        cid="jd_match_good",
                        category="content",
                        severity="pass",
                        title="Healthy job description keyword coverage",
                        detail=f"Matched {len(keywords_matched)} of {len(top_keywords)} extracted JD terms.",
                    )

        grade: AtsGrade = (
            "excellent"
            if score >= 90
            else "good"
            if score >= 75
            else "needs_work"
            if score >= 55
            else "poor"
        )

        return AtsCheckResponse(
            score=score,
            grade=grade,
            pageCount=artifact.page_count,
            wordCount=extracted.word_count,
            extractionSuccess=extraction_ok,
            extractedTextPreview=text[:1500],
            checks=checks,
            keywordsMatched=keywords_matched,
            keywordsMissing=keywords_missing,
        )

    @application.post(f"{prefix}/import", response_model=ImportResponse)
    async def import_resume(
        file: UploadFile = File(...),
        cfg: Settings = Depends(get_cfg),
        compiler: CompilerClient = Depends(get_compiler),
    ) -> ImportResponse:
        chunks: list[bytes] = []
        total = 0
        while True:
            chunk = await file.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > cfg.max_upload_bytes:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"Upload exceeds maximum {cfg.max_upload_bytes} bytes",
                )
            chunks.append(chunk)

        raw_bytes = b"".join(chunks)
        try:
            draft = await parse_resume_upload(
                raw_bytes=raw_bytes,
                filename=file.filename or "resume.txt",
                max_bytes=cfg.max_upload_bytes,
                compiler_client=compiler,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except CompilerClientError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

        return ImportResponse(
            profile=draft.profile,
            warnings=draft.warnings,
            detectedFormat=draft.detected_format,
        )

    @application.post(f"{prefix}/ai/patch", response_model=AiPatchApiResponse)
    async def ai_patch(
        payload: AiPatchRequest,
        cfg: Settings = Depends(get_cfg),
    ) -> AiPatchApiResponse:
        try:
            res = await generate_ai_patch(settings=cfg, request=payload)
        except AiNotConfiguredError as exc:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail=str(exc),
            ) from exc
        except (AiConsentRequiredError, DisallowedPatchError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
        except RuntimeError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=str(exc),
            ) from exc

        return AiPatchApiResponse(
            provider=res.provider,
            model=res.model,
            summary=res.summary,
            patches=res.patches,
            diffs=[
                PatchDiffOut(
                    op=d.op,
                    path=d.path,
                    before=d.before,
                    after=d.after,
                    description=d.description,
                )
                for d in res.diffs
            ],
            patchedProfile=res.patched_profile,
            patchedVariant=res.patched_variant,
            warnings=res.warnings,
        )

    @application.post(f"{prefix}/ai/apply-patch", response_model=ApplyPatchResponse)
    def ai_apply_patch(payload: ApplyPatchRequest) -> ApplyPatchResponse:
        try:
            patched_profile, patched_variant, diffs = apply_and_validate_patches(
                profile=payload.profile,
                variant=payload.variant,
                patches=payload.patches,
            )
        except DisallowedPatchError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        return ApplyPatchResponse(
            profile=patched_profile,
            variant=patched_variant,
            diffs=[
                PatchDiffOut(
                    op=d.op,
                    path=d.path,
                    before=d.before,
                    after=d.after,
                    description=d.description,
                )
                for d in diffs
            ],
        )

    @application.post(f"{prefix}/snapshots", response_model=Snapshot)
    def create_snapshot(
        payload: CreateSnapshotRequest,
        request: Request,
        response: Response,
        repo: WorkspaceRepository = Depends(get_repo),
    ) -> Snapshot:
        token = _extract_or_issue_token(request, response, create_if_missing=True)
        assert token is not None
        snap = Snapshot(
            id=f"snap_{secrets.token_hex(8)}",
            label=payload.label,
            profileId=payload.profile.id,
            variantId=payload.variant.id if payload.variant else None,
            profile=payload.profile,
            variant=payload.variant,
            theme=payload.theme,
        )
        return repo.create_snapshot(token, snap)

    @application.post(f"{prefix}/snapshots/{{snapshot_id}}/restore", response_model=WorkspaceResponse)
    def restore_snapshot(
        snapshot_id: str,
        request: Request,
        response: Response,
        repo: WorkspaceRepository = Depends(get_repo),
    ) -> WorkspaceResponse:
        token = _extract_or_issue_token(request, response, create_if_missing=False)
        if token is None:
            raise HTTPException(status_code=404, detail="Workspace not found")

        snapshots = repo.list_snapshots(token)
        target = next((s for s in snapshots if s.id == snapshot_id), None)
        if target is None:
            raise HTTPException(status_code=404, detail="Snapshot not found")

        existing = repo.get_workspace(token)
        variants = list(existing.variants) if existing else []
        if target.variant is not None:
            replaced = False
            for idx, v in enumerate(variants):
                if v.id == target.variant.id:
                    variants[idx] = target.variant
                    replaced = True
                    break
            if not replaced:
                variants.append(target.variant)

        record = repo.upsert_workspace(
            token=token,
            profile=target.profile,
            variants=variants,
            active_variant_id=target.variant.id if target.variant else None,
            theme=target.theme,
        )
        return WorkspaceResponse(
            exists=True,
            profile=record.profile,
            variants=record.variants,
            activeVariantId=record.active_variant_id,
            theme=record.theme,
            snapshots=repo.list_snapshots(token),
        )

    return application


app = create_app()
