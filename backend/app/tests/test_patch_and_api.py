from __future__ import annotations

import base64
from pathlib import Path

from fastapi.testclient import TestClient
from pypdf import PdfWriter

from backend.app.config import Settings
from backend.app.db import SqliteWorkspaceRepository
from backend.app.main import create_app
from backend.app.schemas import (
    BulletItem,
    MasterProfile,
    ResumeSection,
    SectionEntry,
    ThemeConfig,
)
from backend.app.services.compiler_client import CompilerClient


def _sample_pdf_bytes() -> bytes:
    import io

    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _sample_profile() -> MasterProfile:
    return MasterProfile(
        id="prof_1",
        fullName="Ada Lovelace",
        headline="Principal Systems Engineer",
        email="ada@example.com",
        sections=[
            ResumeSection(
                id="sec_exp",
                kind="experience",
                title="Experience",
                entries=[
                    SectionEntry(
                        id="ent_1",
                        title="Staff Engineer",
                        subtitle="Analytical Engines",
                        bullets=[
                            BulletItem(id="bul_1", text="Designed core compiler pipeline.")
                        ],
                    )
                ],
            )
        ],
    )


def _make_test_client(tmp_path: Path, *, ai_enabled: bool = False):
    import httpx

    db_path = tmp_path / "test.db"
    cache_dir = tmp_path / "pdf_cache"
    settings = Settings(
        database_url=f"sqlite:///{db_path}",
        compiler_url="http://mock-compiler:8001",
        pdf_cache_dir=str(cache_dir),
        ai_provider="openai" if ai_enabled else "",
        ai_api_key="sk-test" if ai_enabled else "",
        ai_model="gpt-4o-mini" if ai_enabled else "",
    )
    repo = SqliteWorkspaceRepository(settings.database_url)
    repo.init_schema()

    compile_calls = {"count": 0}
    pdf_bytes = _sample_pdf_bytes()

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/compile":
            compile_calls["count"] += 1
            return httpx.Response(
                200,
                json={
                    "pdfBase64": base64.b64encode(pdf_bytes).decode("ascii"),
                    "pageCount": 1,
                    "compileTimeMs": 12,
                    "page2SpillSnippet": None,
                    "warnings": [],
                },
            )
        if request.url.path == "/extract-text":
            return httpx.Response(
                200,
                json={
                    "text": "Ada Lovelace\nada@example.com\nExperience\nStaff Engineer",
                    "pageCount": 1,
                    "wordCount": 7,
                    "warnings": [],
                },
            )
        return httpx.Response(404)

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    compiler = CompilerClient(settings=settings, repository=repo, http_client=mock_http)
    app = create_app(settings=settings, repository=repo, compiler_client=compiler)
    return app, repo, cache_dir, compile_calls


def test_ai_patch_security_and_501_unconfigured(tmp_path: Path) -> None:
    app, _repo, _cache, _calls = _make_test_client(tmp_path, ai_enabled=False)
    profile = _sample_profile().model_dump(mode="json")

    with TestClient(app) as client:
        # consentGranted=false rejected by Pydantic schema (422)
        resp_no_consent = client.post(
            "/api/v1/ai/patch",
            json={
                "consentGranted": False,
                "task": "improve_bullets",
                "profile": profile,
            },
        )
        assert resp_no_consent.status_code in (400, 422)

        # Unconfigured AI key returns 501
        resp_501 = client.post(
            "/api/v1/ai/patch",
            json={
                "consentGranted": True,
                "task": "improve_bullets",
                "profile": profile,
            },
        )
        assert resp_501.status_code == 501

        # Disallowed pointer path rejected
        resp_bad_ptr = client.post(
            "/api/v1/ai/apply-patch",
            json={
                "profile": profile,
                "patches": [
                    {"op": "replace", "path": "/profile/id", "value": "hijacked"}
                ],
            },
        )
        assert resp_bad_ptr.status_code == 400

        # Schema-invalid mutation rejected
        resp_bad_schema = client.post(
            "/api/v1/ai/apply-patch",
            json={
                "profile": profile,
                "patches": [
                    {
                        "op": "replace",
                        "path": "/profile/sections/0/entries/0/url",
                        "value": "javascript:alert(1)",
                    }
                ],
            },
        )
        assert resp_bad_schema.status_code == 400


def test_compile_sha256_cache_etag_and_delete_workspace(tmp_path: Path) -> None:
    app, _repo, cache_dir, compile_calls = _make_test_client(tmp_path)
    profile = _sample_profile().model_dump(mode="json")
    theme = ThemeConfig().model_dump(mode="json")

    with TestClient(app) as client:
        # Save workspace to receive opaque HTTP-only cookie
        put_resp = client.put(
            "/api/v1/workspace",
            json={"profile": profile, "variants": [], "theme": theme},
        )
        assert put_resp.status_code == 200

        # First compile hits mock compiler
        c1 = client.post(
            "/api/v1/compile",
            json={"profile": profile, "theme": theme},
        )
        assert c1.status_code == 200
        data1 = c1.json()
        assert data1["cacheHit"] is False
        assert data1["cached"] is False
        assert compile_calls["count"] == 1

        sha = data1["sha256"]
        cached_pdf = cache_dir / f"{sha}.pdf"
        assert cached_pdf.is_file()

        # Second compile hits SHA-256 disk cache
        c2 = client.post(
            "/api/v1/compile",
            json={"profile": profile, "theme": theme},
        )
        assert c2.status_code == 200
        data2 = c2.json()
        assert data2["cacheHit"] is True
        assert data2["cached"] is True
        assert data2["sha256"] == sha
        assert compile_calls["count"] == 1

        # Artifact endpoint supports ETag + 304 Not Modified
        art_resp = client.get(f"/api/v1/artifacts/{sha}.pdf")
        assert art_resp.status_code == 200
        etag = art_resp.headers["ETag"]
        art_304 = client.get(
            f"/api/v1/artifacts/{sha}.pdf",
            headers={"If-None-Match": etag},
        )
        assert art_304.status_code == 304

        # DELETE /workspace removes DB rows AND cached PDF files on disk
        del_resp = client.delete("/api/v1/workspace")
        assert del_resp.status_code == 200
        del_data = del_resp.json()
        assert del_data["deletedWorkspaces"] == 1
        assert del_data["deletedPdfFiles"] == 1
        assert not cached_pdf.exists()
