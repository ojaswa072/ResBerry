from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Literal

from pypdf import PdfReader

from backend.app.schemas import MasterProfile, ResumeVariant, ThemeConfig
from backend.app.services.compiler_client import CompileArtifact, CompilerClient

MAX_AUTOFIT_ITERATIONS = 10
SECTION_GAP_FLOOR_PT = 4.0
LINE_HEIGHT_FLOOR = 1.06
MARGIN_FLOOR_IN = 0.35
FONT_SIZE_FLOOR_PT = 9.2
FONT_SIZE_STEP_PT = 0.2
UNDERFILL_MIN_PAGE2_LINES = 6


@dataclass(frozen=True)
class AutofitResult:
    adjusted_theme: ThemeConfig
    compile_artifact: CompileArtifact
    iterations: int
    target_pages: Literal["1", "2"]
    overflowing: bool
    underfill: bool
    page2_line_count: int | None
    spill_snippet: str | None
    changes_applied: list[str]
    warnings: list[str]


def _count_page2_lines(pdf_bytes: bytes) -> int | None:
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        if len(reader.pages) < 2:
            return None
        text = reader.pages[1].extract_text() or ""
        non_empty_lines = [line for line in text.splitlines() if line.strip()]
        return len(non_empty_lines)
    except Exception:
        return None


def _next_tightened_theme(theme: ThemeConfig) -> tuple[ThemeConfig, str] | None:
    # 1. Tighten sectionGapPt down to 4pt
    if theme.sectionGapPt > SECTION_GAP_FLOOR_PT + 1e-6:
        next_gap = max(SECTION_GAP_FLOOR_PT, round(theme.sectionGapPt - 5.0, 1))
        if next_gap < theme.sectionGapPt:
            return (
                theme.model_copy(update={"sectionGapPt": next_gap}),
                f"sectionGapPt: {theme.sectionGapPt:.1f}pt -> {next_gap:.1f}pt",
            )

    # 2. Tighten lineHeight down to 1.06
    if theme.lineHeight > LINE_HEIGHT_FLOOR + 1e-6:
        next_lh = max(LINE_HEIGHT_FLOOR, round(theme.lineHeight - 0.09, 2))
        if next_lh < theme.lineHeight:
            return (
                theme.model_copy(update={"lineHeight": next_lh}),
                f"lineHeight: {theme.lineHeight:.2f} -> {next_lh:.2f}",
            )

    # 3. Tighten uniform margins down to 0.35in
    current_margins = (
        theme.marginTopIn,
        theme.marginBottomIn,
        theme.marginLeftIn,
        theme.marginRightIn,
    )
    if any(m > MARGIN_FLOOR_IN + 1e-6 for m in current_margins):
        next_top = max(MARGIN_FLOOR_IN, round(theme.marginTopIn - 0.15, 2))
        next_bottom = max(MARGIN_FLOOR_IN, round(theme.marginBottomIn - 0.15, 2))
        next_left = max(MARGIN_FLOOR_IN, round(theme.marginLeftIn - 0.15, 2))
        next_right = max(MARGIN_FLOOR_IN, round(theme.marginRightIn - 0.15, 2))
        if (next_top, next_bottom, next_left, next_right) != current_margins:
            return (
                theme.model_copy(
                    update={
                        "marginTopIn": next_top,
                        "marginBottomIn": next_bottom,
                        "marginLeftIn": next_left,
                        "marginRightIn": next_right,
                    }
                ),
                (
                    f"margins: ({theme.marginTopIn:.2f}, {theme.marginBottomIn:.2f}, "
                    f"{theme.marginLeftIn:.2f}, {theme.marginRightIn:.2f})in -> "
                    f"({next_top:.2f}, {next_bottom:.2f}, {next_left:.2f}, {next_right:.2f})in"
                ),
            )

    # 4. Tighten fontSizePt in 0.2pt steps down to hard floor 9.2pt
    if theme.fontSizePt > FONT_SIZE_FLOOR_PT + 1e-6:
        next_fs = max(
            FONT_SIZE_FLOOR_PT,
            round(theme.fontSizePt - FONT_SIZE_STEP_PT, 2),
        )
        if next_fs < theme.fontSizePt:
            return (
                theme.model_copy(update={"fontSizePt": next_fs}),
                f"fontSizePt: {theme.fontSizePt:.1f}pt -> {next_fs:.1f}pt",
            )

    return None


async def run_autofit(
    *,
    compiler_client: CompilerClient,
    profile: MasterProfile,
    variant: ResumeVariant | None,
    theme: ThemeConfig,
    target_pages: Literal["1", "2"] = "1",
    include_tex: bool = False,
    workspace_token: str | None = None,
) -> AutofitResult:
    current_theme = theme
    changes_applied: list[str] = []
    iterations = 0

    artifact = await compiler_client.compile_resume(
        profile=profile,
        variant=variant,
        theme=current_theme,
        include_tex=include_tex,
        workspace_token=workspace_token,
    )
    iterations += 1

    if target_pages == "1":
        while artifact.page_count > 1 and iterations < MAX_AUTOFIT_ITERATIONS:
            step = _next_tightened_theme(current_theme)
            if step is None:
                break
            next_theme, change_desc = step
            current_theme = next_theme
            changes_applied.append(change_desc)

            artifact = await compiler_client.compile_resume(
                profile=profile,
                variant=variant,
                theme=current_theme,
                include_tex=include_tex,
                workspace_token=workspace_token,
            )
            iterations += 1

    overflowing = (target_pages == "1" and artifact.page_count > 1) or (
        target_pages == "2" and artifact.page_count > 2
    )

    page2_line_count: int | None = None
    underfill = False
    warnings = list(artifact.warnings)

    if artifact.page_count == 2:
        page2_line_count = _count_page2_lines(artifact.pdf_bytes)
        if page2_line_count is not None and page2_line_count < UNDERFILL_MIN_PAGE2_LINES:
            underfill = True
            warnings.append(
                f"Page 2 underfill detected: only {page2_line_count} lines on page 2 "
                f"(< {UNDERFILL_MIN_PAGE2_LINES}); consider trimming bullets or tightening layout for 1 page."
            )

    if overflowing:
        warnings.append(
            f"Resume still spans {artifact.page_count} pages at autofit floors "
            f"(target={target_pages}); hide older entries or bullets in the active variant."
        )

    return AutofitResult(
        adjusted_theme=current_theme,
        compile_artifact=artifact,
        iterations=iterations,
        target_pages=target_pages,
        overflowing=overflowing,
        underfill=underfill,
        page2_line_count=page2_line_count,
        spill_snippet=artifact.page2_spill_snippet if artifact.page_count >= 2 else None,
        changes_applied=changes_applied,
        warnings=warnings,
    )
