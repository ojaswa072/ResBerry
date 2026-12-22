from __future__ import annotations

import asyncio

from pypdf import PdfWriter

from backend.app.schemas import MasterProfile, ThemeConfig
from backend.app.services import autofit as autofit_module
from backend.app.services.autofit import run_autofit
from backend.app.services.compiler_client import CompileArtifact


def _dummy_pdf_bytes(num_pages: int) -> bytes:
    import io

    writer = PdfWriter()
    for _ in range(num_pages):
        writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


class FakeCompilerClient:
    def __init__(self, page_fn) -> None:  # type: ignore[no-untyped-def]
        self._page_fn = page_fn
        self.recorded_themes: list[ThemeConfig] = []

    async def compile_resume(
        self,
        *,
        profile: MasterProfile,
        variant=None,
        theme: ThemeConfig,
        include_tex: bool = False,
        workspace_token: str | None = None,
    ) -> CompileArtifact:
        self.recorded_themes.append(theme)
        pages, spill = self._page_fn(theme)
        return CompileArtifact(
            sha256="a" * 64,
            etag='"' + ("a" * 64) + '"',
            pdf_bytes=_dummy_pdf_bytes(pages),
            page_count=pages,
            compile_time_ms=10,
            cache_hit=False,
            page2_spill_snippet=spill,
            warnings=[],
            tex_source=None,
        )


def test_autofit_step_down_order_and_convergence() -> None:
    profile = MasterProfile(id="p1", fullName="Ada Lovelace")
    theme = ThemeConfig(
        sectionGapPt=9.0,
        lineHeight=1.15,
        marginTopIn=0.55,
        marginBottomIn=0.55,
        marginLeftIn=0.60,
        marginRightIn=0.60,
        fontSizePt=10.5,
    )

    # Converges to 1 page once fontSizePt drops to <= 10.3
    def page_fn(t: ThemeConfig) -> tuple[int, str | None]:
        if t.fontSizePt <= 10.3 and t.marginTopIn <= 0.35:
            return 1, None
        return 2, "Overflowing bullet on page 2"

    fake = FakeCompilerClient(page_fn)
    result = asyncio.run(
        run_autofit(
            compiler_client=fake,  # type: ignore[arg-type]
            profile=profile,
            variant=None,
            theme=theme,
            target_pages="1",
        )
    )

    assert result.overflowing is False
    assert result.compile_artifact.page_count == 1
    assert result.adjusted_theme.sectionGapPt == 4.0
    assert result.adjusted_theme.lineHeight == 1.06
    assert result.adjusted_theme.marginTopIn == 0.35
    assert result.adjusted_theme.fontSizePt == 10.3

    # Verify exact priority order in recorded themes
    assert fake.recorded_themes[1].sectionGapPt == 4.0
    assert fake.recorded_themes[2].lineHeight == 1.06
    assert fake.recorded_themes[3].marginTopIn < 0.55
    assert fake.recorded_themes[-1].fontSizePt == 10.3


def test_autofit_stops_at_hard_floors_with_overflow_and_spill_snippet() -> None:
    profile = MasterProfile(id="p2", fullName="Grace Hopper")
    tight_start = ThemeConfig(
        sectionGapPt=4.0,
        lineHeight=1.06,
        marginTopIn=0.35,
        marginBottomIn=0.35,
        marginLeftIn=0.35,
        marginRightIn=0.35,
        fontSizePt=9.6,
    )

    def always_overflow(_t: ThemeConfig) -> tuple[int, str | None]:
        return 2, "Older internship entry spilled onto page 2"

    fake = FakeCompilerClient(always_overflow)
    result = asyncio.run(
        run_autofit(
            compiler_client=fake,  # type: ignore[arg-type]
            profile=profile,
            variant=None,
            theme=tight_start,
            target_pages="1",
        )
    )

    assert result.overflowing is True
    assert result.spill_snippet == "Older internship entry spilled onto page 2"
    assert result.adjusted_theme.fontSizePt == 9.2
    assert result.adjusted_theme.marginTopIn == 0.35
    assert result.iterations <= 10


def test_autofit_detects_page2_underfill_warning(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    profile = MasterProfile(id="p3", fullName="Alan Turing")
    theme = ThemeConfig()

    monkeypatch.setattr(autofit_module, "_count_page2_lines", lambda _pdf: 3)

    fake = FakeCompilerClient(lambda _t: (2, "Only 3 trailing lines"))
    result = asyncio.run(
        run_autofit(
            compiler_client=fake,  # type: ignore[arg-type]
            profile=profile,
            variant=None,
            theme=theme,
            target_pages="2",
        )
    )

    assert result.overflowing is False
    assert result.underfill is True
    assert result.page2_line_count == 3
    assert any("underfill" in w.lower() for w in result.warnings)
