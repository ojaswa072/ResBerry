from __future__ import annotations

import pytest

from backend.app.latex.renderer import UnsafeLatexError, render_resume_tex, validate_tex_primitives
from backend.app.latex.sanitizer import (
    escape_latex_plain,
    render_inline_markdown,
    sanitize_filename,
    sanitize_url,
)
from backend.app.schemas import (
    BulletItem,
    MasterProfile,
    ResumeSection,
    SectionEntry,
    ThemeConfig,
)


def test_single_pass_escapes_special_characters_without_double_escaping() -> None:
    assert escape_latex_plain("50% faster") == r"50\% faster"
    assert escape_latex_plain("R&D $100k C++ #1") == r"R\&D \$100k C++ \#1"
    assert escape_latex_plain("a_b") == r"a\_b"
    assert escape_latex_plain("~ ^ {} \\") == (
        r"\textasciitilde{} \textasciicircum{} \{\} \textbackslash{}"
    )


def test_inline_markdown_bold_italic_links_and_unmatched_literals() -> None:
    rendered = render_inline_markdown(
        "Built **fast** *reliable* tools; see [Docs](https://example.com/a_b?x=1&y=2) and 5 * 2 **unclosed"
    )
    assert r"\textbf{fast}" in rendered
    assert r"\textit{reliable}" in rendered
    assert r"\href{https://example.com/a_b?x=1&y=2}{Docs}" in rendered
    # Unmatched delimiters remain literal and properly escaped
    assert "5 * 2 **unclosed" in rendered
    # Braces from \textbf were NOT double-escaped
    assert r"\textbf\{" not in rendered


def test_malicious_markdown_and_url_schemes_neutralized() -> None:
    with pytest.raises(ValueError):
        sanitize_url("javascript:alert(1)")

    rendered = render_inline_markdown("Click [x](javascript:alert(1)) now")
    assert r"\href" not in rendered
    assert "[x](javascript:alert(1))" in rendered


def test_malicious_tex_primitives_neutralized_when_entered_as_text_and_blocked_when_raw() -> None:
    # When entered as resume text, escaper neutralizes backslash commands into \textbackslash{}
    escaped = escape_latex_plain(r"\input{/etc/passwd} \openout \write18{id} \def\x{\x}")
    assert r"\textbackslash{}input" in escaped
    assert r"\textbackslash{}write18" in escaped

    # Post-render static primitive guard rejects raw dangerous primitives
    for payload in (
        r"\input{/etc/passwd}",
        r"\openout\myfile=secret.txt",
        r"\write18{id}",
        r"\def\x{\x}",
        r"\catcode`\@=11",
        r"\csname write\endcsname",
    ):
        with pytest.raises(UnsafeLatexError):
            validate_tex_primitives(payload)

    # Guard allows dual-compatibility glyphtounicode \input
    validate_tex_primitives(r"\ifPDFTeX\input{glyphtounicode}\fi")


def test_single_name_full_name_renders_cleanly() -> None:
    profile = MasterProfile(
        id="p_single",
        fullName="Cher",
        sections=[
            ResumeSection(
                id="sec_exp",
                kind="experience",
                title="Experience",
                entries=[
                    SectionEntry(
                        id="ent_1",
                        title="Lead Engineer",
                        subtitle="Acme",
                        endDate="Present",
                        bullets=[
                            BulletItem(id="b1", text="Cut latency by **40%** using *Rust*.")
                        ],
                    )
                ],
            )
        ],
    )
    tex = render_resume_tex(profile, None, ThemeConfig(), template_override="universal_ats")
    assert "Cher" in tex
    assert r"\textbf{40\%}" in tex
    assert r"\textit{Rust}" in tex
    assert r"\input{glyphtounicode}" in tex
    assert r"\needspace{3\baselineskip}" in tex


def test_filename_sanitizer() -> None:
    assert sanitize_filename("../../CON", extension="tex") == "resume.tex"
    assert sanitize_filename("../../../etc/passwd", extension="pdf") == "etc-passwd.pdf"
    assert sanitize_filename("CON", default="resume", extension="tex") == "resume.tex"
