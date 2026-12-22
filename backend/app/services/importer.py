from __future__ import annotations

import re
import uuid
from dataclasses import dataclass

from backend.app.latex.renderer import UnsafeLatexError, validate_tex_primitives
from backend.app.schemas import (
    BulletItem,
    ContactLink,
    MasterProfile,
    ResumeSection,
    SectionEntry,
    SectionKind,
    SkillGroup,
)
from backend.app.services.compiler_client import CompilerClient

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
URL_RE = re.compile(r"https?://[^\s<>()\"']+")
PHONE_RE = re.compile(r"(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})")
DATE_RANGE_RE = re.compile(
    r"((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}-\d{2}|\d{4})"
    r"\s*(?:-|–|—|to)\s*"
    r"(Present|Current|Expected(?:\s+\w+\s+\d{4}|\s+\d{4})?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}-\d{2}|\d{4})",
    re.IGNORECASE,
)

SECTION_HEADING_MAP: dict[str, SectionKind] = {
    "summary": "summary",
    "professional summary": "summary",
    "profile": "summary",
    "objective": "summary",
    "about": "summary",
    "experience": "experience",
    "work experience": "experience",
    "professional experience": "experience",
    "employment": "experience",
    "education": "education",
    "academic background": "education",
    "projects": "projects",
    "selected projects": "projects",
    "skills": "skills",
    "technical skills": "skills",
    "core competencies": "skills",
    "certifications": "certifications",
    "certificates": "certifications",
    "awards": "awards",
    "honors": "awards",
    "honors and awards": "awards",
    "publications": "publications",
    "volunteer": "volunteer",
    "volunteering": "volunteer",
}

_TEX_COMMENT_RE = re.compile(r"(?<!\\)%.*$", re.MULTILINE)
_TEX_HREF_RE = re.compile(r"\\href\{([^{}]*)\}\{([^{}]*)\}")
_TEX_SIMPLE_CMD_RE = re.compile(
    r"\\(?:textbf|textit|emph|underline|textsc|textsf|texttt|section\*?|subsection\*?)\{([^{}]*)\}"
)
_TEX_ENV_RE = re.compile(r"\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])?")
_TEX_OTHER_CMD_RE = re.compile(r"\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?")


@dataclass(frozen=True)
class ImportDraftResult:
    profile: MasterProfile
    warnings: list[str]
    detected_format: str


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def _strip_tex_to_plain_lines(tex_source: str) -> list[str]:
    # Reject dangerous primitives before parsing imported .tex
    validate_tex_primitives(tex_source)

    text = tex_source
    # Drop preamble if \begin{document} is present
    doc_start = text.find(r"\begin{document}")
    if doc_start != -1:
        text = text[doc_start + len(r"\begin{document}") :]
    doc_end = text.find(r"\end{document}")
    if doc_end != -1:
        text = text[:doc_end]

    text = _TEX_COMMENT_RE.sub("", text)
    text = _TEX_HREF_RE.sub(
        lambda m: f"[{m.group(2).strip()}]({m.group(1).strip()})",
        text,
    )
    for _ in range(3):
        text = _TEX_SIMPLE_CMD_RE.sub(lambda m: f"\n{m.group(1)}\n" if "section" in m.group(0) else m.group(1), text)

    text = text.replace(r"\item", "\n- ")
    text = text.replace(r"\\", "\n").replace(r"\par", "\n")
    text = _TEX_ENV_RE.sub("\n", text)
    text = _TEX_OTHER_CMD_RE.sub(" ", text)

    unescape_pairs = (
        (r"\%", "%"),
        (r"\&", "&"),
        (r"\$", "$"),
        (r"\#", "#"),
        (r"\_", "_"),
        (r"\{", "{"),
        (r"\}", "}"),
        (r"\textbackslash{}", "\\"),
        (r"\textasciitilde{}", "~"),
        (r"\textasciicircum{}", "^"),
    )
    for src, dst in unescape_pairs:
        text = text.replace(src, dst)

    text = text.replace("{", "").replace("}", "")
    return [line.strip() for line in text.splitlines() if line.strip()]


def _parse_lines_to_profile(
    lines: list[str],
    warnings: list[str],
) -> MasterProfile:
    if not lines:
        warnings.append("No readable lines found; created a blank starter profile.")
        return MasterProfile(id=_new_id("prof"), fullName="Imported Candidate")

    # Header extraction from top lines before first recognized section heading
    header_lines: list[str] = []
    body_start_idx = len(lines)
    for idx, line in enumerate(lines):
        normalized = re.sub(r"[:\-–—]+$", "", line).strip().lower()
        if idx > 0 and normalized in SECTION_HEADING_MAP:
            body_start_idx = idx
            break
        if len(header_lines) < 5:
            header_lines.append(line)
        else:
            body_start_idx = idx
            break

    full_name = header_lines[0][:120] if header_lines else "Imported Candidate"
    if "|" in full_name or "@" in full_name:
        first_token = full_name.split("|")[0].strip()
        if first_token and "@" not in first_token:
            full_name = first_token
        else:
            full_name = "Imported Candidate"
            warnings.append("Could not confidently detect fullName; please verify.")

    header_blob = "\n".join(header_lines)
    email_match = EMAIL_RE.search(header_blob)
    email = email_match.group(0) if email_match else None

    phone_match = PHONE_RE.search(header_blob)
    phone = phone_match.group(0).strip() if phone_match else None

    links: list[ContactLink] = []
    seen_urls: set[str] = set()
    for url_match in URL_RE.finditer(header_blob):
        url = url_match.group(0).rstrip(".,;:")
        if url not in seen_urls:
            seen_urls.add(url)
            label = "LinkedIn" if "linkedin.com" in url.lower() else (
                "GitHub" if "github.com" in url.lower() else "Website"
            )
            try:
                links.append(ContactLink(id=_new_id("lnk"), label=label, url=url))
            except ValueError:
                warnings.append(f"Skipped invalid URL in header: {url[:80]}")

    sections: list[ResumeSection] = []
    current_section: ResumeSection | None = None
    summary_buffer: list[str] = []

    def flush_summary() -> None:
        nonlocal summary_buffer
        if current_section and current_section.kind == "summary" and summary_buffer:
            current_section.summaryText = " ".join(summary_buffer)[:3000]
            summary_buffer = []

    for raw_line in lines[body_start_idx:]:
        clean_heading = re.sub(r"[:\-–—]+$", "", raw_line).strip().lower()
        if clean_heading in SECTION_HEADING_MAP and len(raw_line) <= 60:
            flush_summary()
            kind = SECTION_HEADING_MAP[clean_heading]
            current_section = ResumeSection(
                id=_new_id("sec"),
                kind=kind,
                title=raw_line.strip(":-–— ").title()[:80],
            )
            sections.append(current_section)
            continue

        if current_section is None:
            current_section = ResumeSection(
                id=_new_id("sec"),
                kind="summary",
                title="Summary",
            )
            sections.append(current_section)

        if current_section.kind == "summary":
            summary_buffer.append(raw_line)
            continue

        if current_section.kind == "skills":
            if ":" in raw_line:
                cat, rest = raw_line.split(":", 1)
                items = [item.strip() for item in re.split(r"[,;|]", rest) if item.strip()]
                if items and len(current_section.skillGroups) < 25:
                    current_section.skillGroups.append(
                        SkillGroup(
                            id=_new_id("skl"),
                            category=cat.strip()[:80] or "Skills",
                            items=items[:60],
                        )
                    )
                    continue
            items = [item.strip() for item in re.split(r"[,;|]", raw_line) if item.strip()]
            if items and len(current_section.skillGroups) < 25:
                current_section.skillGroups.append(
                    SkillGroup(
                        id=_new_id("skl"),
                        category="Core Skills",
                        items=items[:60],
                    )
                )
            continue

        is_bullet = raw_line.startswith(("- ", "* ", "• ", "· "))
        if is_bullet:
            bullet_text = raw_line[2:].strip()[:1000]
            if bullet_text:
                if not current_section.entries:
                    current_section.entries.append(
                        SectionEntry(id=_new_id("ent"), title="Details")
                    )
                if len(current_section.entries[-1].bullets) < 30:
                    current_section.entries[-1].bullets.append(
                        BulletItem(id=_new_id("bul"), text=bullet_text)
                    )
            continue

        date_match = DATE_RANGE_RE.search(raw_line)
        start_date: str | None = None
        end_date: str | None = None
        title_text = raw_line
        if date_match:
            start_date = date_match.group(1).strip()[:40]
            end_date = date_match.group(2).strip()[:40]
            title_text = (
                raw_line[: date_match.start()] + raw_line[date_match.end() :]
            ).strip(" |-–—")

        subtitle: str | None = None
        if " — " in title_text:
            left, right = title_text.split(" — ", 1)
            title_text = left.strip()
            subtitle = right.strip()[:160] or None
        elif " | " in title_text:
            left, right = title_text.split(" | ", 1)
            title_text = left.strip()
            subtitle = right.strip()[:160] or None

        if len(current_section.entries) < 50:
            current_section.entries.append(
                SectionEntry(
                    id=_new_id("ent"),
                    title=(title_text or "Untitled Entry")[:160],
                    subtitle=subtitle,
                    startDate=start_date,
                    endDate=end_date,
                )
            )

    flush_summary()
    warnings.append(
        "Imported draft is non-destructive; review section titles, dates, and bullets before exporting."
    )

    return MasterProfile(
        id=_new_id("prof"),
        fullName=full_name,
        email=email,
        phone=phone,
        links=links[:10],
        sections=sections[:25],
    )


async def parse_resume_upload(
    *,
    raw_bytes: bytes,
    filename: str,
    max_bytes: int,
    compiler_client: CompilerClient,
) -> ImportDraftResult:
    if not raw_bytes:
        raise ValueError("Uploaded resume file is empty")
    if len(raw_bytes) > max_bytes:
        raise ValueError(f"Uploaded file exceeds maximum {max_bytes} bytes")

    lower_name = filename.lower().strip()
    warnings: list[str] = []

    if raw_bytes.startswith(b"%PDF-") or lower_name.endswith(".pdf"):
        extracted = await compiler_client.extract_pdf_text(raw_bytes)
        warnings.extend(extracted.warnings)
        lines = [ln.strip() for ln in extracted.text.splitlines() if ln.strip()]
        profile = _parse_lines_to_profile(lines, warnings)
        return ImportDraftResult(
            profile=profile,
            warnings=warnings,
            detected_format="pdf",
        )

    try:
        decoded = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        decoded = raw_bytes.decode("latin-1", errors="replace")
        warnings.append("Input was not valid UTF-8; decoded with fallback encoding.")

    if lower_name.endswith(".tex") or r"\documentclass" in decoded or r"\begin{document}" in decoded:
        try:
            lines = _strip_tex_to_plain_lines(decoded)
        except UnsafeLatexError as exc:
            raise ValueError(f"Rejected unsafe LaTeX in uploaded .tex file: {exc}") from exc
        profile = _parse_lines_to_profile(lines, warnings)
        return ImportDraftResult(
            profile=profile,
            warnings=warnings,
            detected_format="tex",
        )

    lines = [ln.strip() for ln in decoded.splitlines() if ln.strip()]
    profile = _parse_lines_to_profile(lines, warnings)
    return ImportDraftResult(
        profile=profile,
        warnings=warnings,
        detected_format="txt",
    )
