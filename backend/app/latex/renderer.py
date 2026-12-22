from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from backend.app.config import ALLOWED_FONT_BY_ID, FontSpec
from backend.app.latex.sanitizer import (
    escape_href_url,
    escape_latex_plain,
    render_inline_markdown,
    sanitize_url,
)
from backend.app.schemas import (
    MasterProfile,
    ResumeSection,
    ResumeVariant,
    ThemeConfig,
)

# Bump whenever template markup or rendering semantics change to invalidate PDF cache.
TEMPLATE_VERSION = "2025.05.2"

TEMPLATES_DIR = Path(__file__).resolve().parent / "templates"

# Verification mapping: every fontId in backend/app/config.py matches the exact
# OpenType/TrueType font family installed and verified via `fc-list` in compiler/Dockerfile:
#   - tex_gyre_heros     -> "TeX Gyre Heros"     (apt: fonts-texgyre)
#   - carlito            -> "Carlito"            (apt: fonts-crosextra-carlito)
#   - liberation_sans    -> "Liberation Sans"    (apt: fonts-liberation2)
#   - latin_modern_sans  -> "Latin Modern Sans"  (apt: fonts-lmodern)
#   - tex_gyre_termes    -> "TeX Gyre Termes"    (apt: fonts-texgyre)
#   - tex_gyre_pagella   -> "TeX Gyre Pagella"   (apt: fonts-texgyre)
#   - caladea            -> "Caladea"            (apt: fonts-crosextra-caladea)
#   - latin_modern_roman -> "Latin Modern Roman" (apt: fonts-lmodern)
#   - lato               -> "Lato"               (apt: fonts-lato)
#   - roboto             -> "Roboto"             (apt: fonts-roboto-unhinted)
#   - open_sans          -> "Open Sans"          (apt: fonts-open-sans)
#   - eb_garamond        -> "EB Garamond 12"     (apt: fonts-ebgaramond)
TEMPLATE_FILES: dict[str, str] = {
    "universal_ats": "universal_ats.tex.j2",
    "compact_tech": "compact_tech.tex.j2",
    "classic_serif": "classic_serif.tex.j2",
    # Compatibility mapping for Step 1 ThemeConfig.templateId literals:
    "classic": "universal_ats.tex.j2",
    "modern_minimal": "compact_tech.tex.j2",
    "executive": "classic_serif.tex.j2",
}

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


class UnsafeLatexError(ValueError):
    """Raised when rendered LaTeX fails static primitive safety checks."""


def validate_tex_primitives(tex_source: str) -> None:
    if "\x00" in tex_source:
        raise UnsafeLatexError("NUL byte is not allowed in rendered LaTeX")

    for label, pattern in FORBIDDEN_PRIMITIVE_PATTERNS:
        if pattern.search(tex_source):
            raise UnsafeLatexError(f"Forbidden LaTeX primitive detected: {label}")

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
            raise UnsafeLatexError(f"Forbidden or unsafe \\input target: {target!r}")


_JINJA_ENV = Environment(
    loader=FileSystemLoader(str(TEMPLATES_DIR)),
    block_start_string=r"\BLOCK{",
    block_end_string="}",
    variable_start_string=r"\VAR{",
    variable_end_string="}",
    comment_start_string=r"\#{",
    comment_end_string="}",
    autoescape=False,
    trim_blocks=True,
    lstrip_blocks=True,
    undefined=StrictUndefined,
)


def _format_date_range(start_date: str | None, end_date: str | None) -> str:
    start = escape_latex_plain(start_date) if start_date else ""
    end = escape_latex_plain(end_date) if end_date else ""
    if start and end:
        return f"{start} -- {end}"
    return start or end


def _ordered_visible_sections(
    profile: MasterProfile,
    variant: ResumeVariant | None,
) -> list[ResumeSection]:
    hidden_sections = set(variant.hiddenSectionIds) if variant else set()
    by_id = {sec.id: sec for sec in profile.sections if sec.id not in hidden_sections}

    if not variant or not variant.sectionOrder:
        return [sec for sec in profile.sections if sec.id in by_id]

    ordered: list[ResumeSection] = []
    seen: set[str] = set()
    for sec_id in variant.sectionOrder:
        if sec_id in by_id and sec_id not in seen:
            ordered.append(by_id[sec_id])
            seen.add(sec_id)

    for sec in profile.sections:
        if sec.id in by_id and sec.id not in seen:
            ordered.append(sec)
            seen.add(sec.id)

    return ordered


def _build_render_context(
    profile: MasterProfile,
    variant: ResumeVariant | None,
    theme: ThemeConfig,
) -> dict[str, Any]:
    font: FontSpec = ALLOWED_FONT_BY_ID[theme.fontId]
    hidden_entries = set(variant.hiddenEntryIds) if variant else set()
    hidden_bullets = set(variant.hiddenBulletIds) if variant else set()
    title_overrides = variant.sectionTitles if variant else {}

    links_ctx: list[dict[str, str]] = []
    for link in profile.links:
        try:
            safe_url = sanitize_url(link.url, allow_mailto=True)
        except ValueError:
            continue
        links_ctx.append(
            {
                "label": escape_latex_plain(link.label),
                "href": escape_href_url(safe_url),
            }
        )

    email_href = ""
    email_label = ""
    if profile.email:
        email_label = escape_latex_plain(profile.email)
        try:
            email_href = escape_href_url(
                sanitize_url(f"mailto:{profile.email}", allow_mailto=True)
            )
        except ValueError:
            email_href = ""

    sections_ctx: list[dict[str, Any]] = []
    for sec in _ordered_visible_sections(profile, variant):
        sec_title = title_overrides.get(sec.id, sec.title)

        entries_ctx: list[dict[str, Any]] = []
        for entry in sec.entries:
            if entry.id in hidden_entries:
                continue

            entry_href = ""
            if entry.url:
                try:
                    entry_href = escape_href_url(
                        sanitize_url(entry.url, allow_mailto=False)
                    )
                except ValueError:
                    entry_href = ""

            bullets_ctx = [
                render_inline_markdown(bullet.text, preserve_paragraphs=False)
                for bullet in entry.bullets
                if bullet.id not in hidden_bullets
            ]
            bullets_ctx = [b for b in bullets_ctx if b]

            tags_escaped = [escape_latex_plain(t) for t in entry.tags if t.strip()]
            entries_ctx.append(
                {
                    "id": entry.id,
                    "title": escape_latex_plain(entry.title),
                    "subtitle": escape_latex_plain(entry.subtitle) if entry.subtitle else "",
                    "location": escape_latex_plain(entry.location) if entry.location else "",
                    "dateRange": _format_date_range(entry.startDate, entry.endDate),
                    "grade": escape_latex_plain(entry.grade) if entry.grade else "",
                    "href": entry_href,
                    "tagsJoined": ", ".join(tags_escaped),
                    "bullets": bullets_ctx,
                }
            )

        skills_ctx: list[dict[str, str]] = []
        for grp in sec.skillGroups:
            items_escaped = [escape_latex_plain(item) for item in grp.items if item.strip()]
            if items_escaped:
                skills_ctx.append(
                    {
                        "category": escape_latex_plain(grp.category),
                        "itemsJoined": ", ".join(items_escaped),
                    }
                )

        summary_tex = (
            render_inline_markdown(sec.summaryText, preserve_paragraphs=True)
            if sec.summaryText
            else ""
        )

        # Skip empty sections after variant filtering.
        if not summary_tex and not entries_ctx and not skills_ctx:
            continue

        sections_ctx.append(
            {
                "id": sec.id,
                "kind": sec.kind,
                "title": escape_latex_plain(sec_title),
                "summaryTex": summary_tex,
                "entries": entries_ctx,
                "skillGroups": skills_ctx,
            }
        )

    baseline_skip_pt = round(theme.fontSizePt * theme.lineHeight, 2)
    return {
        "templateVersion": TEMPLATE_VERSION,
        "paperOption": "letterpaper" if theme.paperSize == "letter" else "a4paper",
        "font": {
            "id": font.id,
            "fontspecName": font.fontspec_name,
            "pdflatexPackage": font.pdflatex_package,
            "isSans": font.category == "sans",
        },
        "theme": {
            "fontSizePt": f"{theme.fontSizePt:.2f}",
            "baselineSkipPt": f"{baseline_skip_pt:.2f}",
            "marginTopIn": f"{theme.marginTopIn:.2f}",
            "marginBottomIn": f"{theme.marginBottomIn:.2f}",
            "marginLeftIn": f"{theme.marginLeftIn:.2f}",
            "marginRightIn": f"{theme.marginRightIn:.2f}",
            "sectionGapPt": f"{theme.sectionGapPt:.1f}",
            "textColorHex": theme.textColor.lstrip("#").upper(),
            "headingColorHex": theme.headingColor.lstrip("#").upper(),
            "showLinksUnderline": theme.showLinksUnderline,
        },
        "profile": {
            "fullName": escape_latex_plain(profile.fullName),
            "headline": escape_latex_plain(profile.headline) if profile.headline else "",
            "emailLabel": email_label,
            "emailHref": email_href,
            "phone": escape_latex_plain(profile.phone) if profile.phone else "",
            "location": escape_latex_plain(profile.location) if profile.location else "",
            "links": links_ctx,
        },
        "sections": sections_ctx,
    }


def render_resume_tex(
    profile: MasterProfile,
    variant: ResumeVariant | None,
    theme: ThemeConfig,
    *,
    template_override: str | None = None,
) -> str:
    template_key = template_override or theme.templateId
    template_filename = TEMPLATE_FILES.get(template_key)
    if not template_filename:
        raise ValueError(
            f"Unsupported template {template_key!r}; allowed: {sorted(TEMPLATE_FILES)}"
        )

    context = _build_render_context(profile, variant, theme)
    template = _JINJA_ENV.get_template(template_filename)
    rendered = template.render(**context)
    validate_tex_primitives(rendered)
    return rendered


def compute_render_cache_key(
    profile: MasterProfile,
    variant: ResumeVariant | None,
    theme: ThemeConfig,
) -> str:
    payload = {
        "templateVersion": TEMPLATE_VERSION,
        "profile": profile.model_dump(mode="json", exclude={"updatedAt"}),
        "variant": variant.model_dump(mode="json", exclude={"updatedAt"}) if variant else None,
        "theme": theme.model_dump(mode="json"),
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def compute_tex_sha256(tex_source: str) -> str:
    return hashlib.sha256(tex_source.encode("utf-8")).hexdigest()
