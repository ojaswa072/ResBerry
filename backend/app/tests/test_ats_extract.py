from __future__ import annotations

import base64
import os

import httpx
import pytest

from backend.app.latex.renderer import render_resume_tex
from backend.app.schemas import (
    BulletItem,
    ContactLink,
    MasterProfile,
    ResumeSection,
    SectionEntry,
    SkillGroup,
    ThemeConfig,
)

RUN_INTEGRATION = os.environ.get("RUN_INTEGRATION") == "1"
LIVE_COMPILER_URL = os.environ.get("COMPILER_URL", "http://localhost:8001").rstrip("/")


@pytest.mark.skipif(
    not RUN_INTEGRATION,
    reason="Set RUN_INTEGRATION=1 with a running Tectonic compiler worker to run ATS PDF extraction tests.",
)
@pytest.mark.parametrize("template_id", ["universal_ats", "compact_tech", "classic_serif"])
def test_live_tectonic_all_templates_ats_extract(template_id: str) -> None:
    profile = MasterProfile(
        id="prof_int",
        fullName="Ada Lovelace",
        headline="Principal Systems Engineer",
        email="ada@analytical.org",
        phone="+1-555-0199",
        location="London, UK",
        links=[
            ContactLink(id="lnk_gh", label="GitHub", url="https://github.com/adalovelace"),
        ],
        sections=[
            ResumeSection(
                id="sec_exp",
                kind="experience",
                title="Experience",
                entries=[
                    SectionEntry(
                        id="ent_1",
                        title="Lead Compiler Architect",
                        subtitle="Analytical Engines Ltd.",
                        startDate="2021-03",
                        endDate="Present",
                        bullets=[
                            BulletItem(
                                id="bul_1",
                                text="Improved build efficiency and developer workflow across 12 services.",
                            )
                        ],
                    )
                ],
            ),
            ResumeSection(
                id="sec_skills",
                kind="skills",
                title="Skills",
                skillGroups=[
                    SkillGroup(
                        id="skl_1",
                        category="Languages",
                        items=["Python", "TypeScript", "LaTeX"],
                    )
                ],
            ),
        ],
    )

    tex_source = render_resume_tex(
        profile,
        None,
        ThemeConfig(),
        template_override=template_id,
    )

    with httpx.Client(timeout=20.0) as client:
        comp = client.post(
            f"{LIVE_COMPILER_URL}/compile",
            json={"tex": tex_source, "jobName": "resume"},
        )
        assert comp.status_code == 200, comp.text
        pdf_bytes = base64.b64decode(comp.json()["pdfBase64"])

        ext = client.post(
            f"{LIVE_COMPILER_URL}/extract-text",
            content=pdf_bytes,
            headers={"Content-Type": "application/pdf"},
        )
        assert ext.status_code == 200, ext.text
        extracted_text = ext.json()["text"]

    assert "\ufffd" not in extracted_text

    expected_in_order = [
        "Ada Lovelace",
        "ada@analytical.org",
        "GitHub",
        "Experience" if template_id != "universal_ats" else "EXPERIENCE",
        "Lead Compiler Architect",
        "efficiency",
        "workflow",
        "Skills" if template_id != "universal_ats" else "SKILLS",
        "Python",
    ]
    cursor = -1
    lowered = extracted_text.lower()
    for token in expected_in_order:
        pos = lowered.find(token.lower(), cursor + 1)
        assert pos > cursor, f"Expected {token!r} in order inside extracted text for {template_id}"
        cursor = pos
