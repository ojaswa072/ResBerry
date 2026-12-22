from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator, model_validator

from backend.app.config import (
    ALLOWED_FONT_BY_ID,
    ALLOWED_HEADING_COLOR_HEXES,
    ALLOWED_TEXT_COLOR_HEXES,
    FONT_SIZE_PT_BOUNDS,
    LINE_HEIGHT_BOUNDS,
    MARGIN_IN_BOUNDS,
    SECTION_GAP_PT_BOUNDS,
)

SectionKind = Literal[
    "summary",
    "experience",
    "education",
    "projects",
    "skills",
    "certifications",
    "awards",
    "volunteer",
    "publications",
    "custom",
]

TemplateId = Literal["classic", "modern_minimal", "executive"]
PaperSize = Literal["letter", "a4"]
AtsSeverity = Literal["pass", "info", "warning", "critical"]
AtsCategory = Literal["parsing", "structure", "content", "formatting"]
AtsGrade = Literal["excellent", "good", "needs_work", "poor"]
AiTaskType = Literal[
    "tailor_to_jd",
    "improve_bullets",
    "fix_ats_issues",
    "condense_to_one_page",
]
JsonPatchOp = Literal["add", "remove", "replace", "move", "copy", "test"]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _validate_safe_url(value: str, *, allow_mailto: bool) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("URL cannot be blank")
    parsed = urlparse(cleaned)
    allowed_schemes = {"https", "http"}
    if allow_mailto:
        allowed_schemes.add("mailto")
    if parsed.scheme.lower() not in allowed_schemes:
        raise ValueError(
            f"Unsupported URL scheme {parsed.scheme!r}; allowed: {sorted(allowed_schemes)}"
        )
    if parsed.scheme.lower() in {"http", "https"} and not parsed.netloc:
        raise ValueError("HTTP(S) URL must include a valid host")
    if parsed.scheme.lower() == "mailto" and "@" not in parsed.path:
        raise ValueError("mailto: URL must include an email address")
    return cleaned


def _reject_control_chars(value: str) -> str:
    for ch in value:
        code = ord(ch)
        if code < 32 and ch not in ("\n", "\t"):
            raise ValueError("Control characters are not permitted")
    return value


class ContactLink(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=60)
    url: str = Field(min_length=1, max_length=512)

    @field_validator("label")
    @classmethod
    def check_label(cls, v: str) -> str:
        return _reject_control_chars(v).strip()

    @field_validator("url")
    @classmethod
    def check_url(cls, v: str) -> str:
        return _validate_safe_url(_reject_control_chars(v), allow_mailto=True)


class BulletItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=1000)

    @field_validator("text")
    @classmethod
    def check_text(cls, v: str) -> str:
        cleaned = _reject_control_chars(v).strip()
        if not cleaned:
            raise ValueError("Bullet text cannot be empty")
        return cleaned


class SkillGroup(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    category: str = Field(min_length=1, max_length=80)
    items: list[str] = Field(default_factory=list, max_length=60)

    @field_validator("category")
    @classmethod
    def check_category(cls, v: str) -> str:
        return _reject_control_chars(v).strip()

    @field_validator("items")
    @classmethod
    def check_items(cls, items: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in items:
            s = _reject_control_chars(item).strip()
            if s:
                if len(s) > 80:
                    raise ValueError("Skill item exceeds 80 characters")
                cleaned.append(s)
        return cleaned


class SectionEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=160)
    subtitle: str | None = Field(default=None, max_length=160)
    location: str | None = Field(default=None, max_length=120)
    startDate: str | None = Field(default=None, max_length=40)
    endDate: str | None = Field(default=None, max_length=40)
    grade: str | None = Field(default=None, max_length=80)
    url: str | None = Field(default=None, max_length=512)
    tags: list[str] = Field(default_factory=list, max_length=30)
    bullets: list[BulletItem] = Field(default_factory=list, max_length=30)

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        cleaned = _reject_control_chars(v).strip()
        if not cleaned:
            raise ValueError("Entry title cannot be empty")
        return cleaned

    @field_validator("subtitle", "location", "startDate", "endDate", "grade")
    @classmethod
    def check_optional_text(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = _reject_control_chars(v).strip()
        return cleaned or None

    @field_validator("url")
    @classmethod
    def check_url(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = _reject_control_chars(v).strip()
        if not cleaned:
            return None
        return _validate_safe_url(cleaned, allow_mailto=False)

    @field_validator("tags")
    @classmethod
    def check_tags(cls, tags: list[str]) -> list[str]:
        cleaned: list[str] = []
        for tag in tags:
            s = _reject_control_chars(tag).strip()
            if s:
                if len(s) > 60:
                    raise ValueError("Tag exceeds 60 characters")
                cleaned.append(s)
        return cleaned


class ResumeSection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    kind: SectionKind
    title: str = Field(min_length=1, max_length=80)
    summaryText: str | None = Field(default=None, max_length=3000)
    entries: list[SectionEntry] = Field(default_factory=list, max_length=50)
    skillGroups: list[SkillGroup] = Field(default_factory=list, max_length=25)

    @field_validator("title")
    @classmethod
    def check_title(cls, v: str) -> str:
        cleaned = _reject_control_chars(v).strip()
        if not cleaned:
            raise ValueError("Section title cannot be empty")
        return cleaned

    @field_validator("summaryText")
    @classmethod
    def check_summary(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = _reject_control_chars(v).strip()
        return cleaned or None


class MasterProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    schemaVersion: Literal[1] = 1
    fullName: str = Field(min_length=1, max_length=120)
    headline: str | None = Field(default=None, max_length=160)
    email: str | None = Field(default=None, max_length=160)
    phone: str | None = Field(default=None, max_length=40)
    location: str | None = Field(default=None, max_length=120)
    links: list[ContactLink] = Field(default_factory=list, max_length=10)
    sections: list[ResumeSection] = Field(default_factory=list, max_length=25)
    updatedAt: datetime = Field(default_factory=_utcnow)

    @field_validator("fullName")
    @classmethod
    def check_full_name(cls, v: str) -> str:
        cleaned = _reject_control_chars(v).strip()
        if not cleaned:
            raise ValueError("fullName cannot be empty")
        return cleaned

    @field_validator("headline", "email", "phone", "location")
    @classmethod
    def check_optional_header_field(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = _reject_control_chars(v).strip()
        return cleaned or None


class ThemeConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    templateId: TemplateId = "classic"
    fontId: str = "tex_gyre_heros"
    fontSizePt: float = Field(
        default=10.5,
        ge=FONT_SIZE_PT_BOUNDS[0],
        le=FONT_SIZE_PT_BOUNDS[1],
    )
    lineHeight: float = Field(
        default=1.15,
        ge=LINE_HEIGHT_BOUNDS[0],
        le=LINE_HEIGHT_BOUNDS[1],
    )
    marginTopIn: float = Field(
        default=0.55,
        ge=MARGIN_IN_BOUNDS[0],
        le=MARGIN_IN_BOUNDS[1],
    )
    marginBottomIn: float = Field(
        default=0.55,
        ge=MARGIN_IN_BOUNDS[0],
        le=MARGIN_IN_BOUNDS[1],
    )
    marginLeftIn: float = Field(
        default=0.60,
        ge=MARGIN_IN_BOUNDS[0],
        le=MARGIN_IN_BOUNDS[1],
    )
    marginRightIn: float = Field(
        default=0.60,
        ge=MARGIN_IN_BOUNDS[0],
        le=MARGIN_IN_BOUNDS[1],
    )
    sectionGapPt: float = Field(
        default=9.0,
        ge=SECTION_GAP_PT_BOUNDS[0],
        le=SECTION_GAP_PT_BOUNDS[1],
    )
    textColor: str = "#111827"
    headingColor: str = "#1E3A5F"
    paperSize: PaperSize = "letter"
    showLinksUnderline: bool = False

    @field_validator("fontId")
    @classmethod
    def check_font_id(cls, v: str) -> str:
        if v not in ALLOWED_FONT_BY_ID:
            raise ValueError(
                f"fontId {v!r} is not in allowlist: {sorted(ALLOWED_FONT_BY_ID)}"
            )
        return v

    @field_validator("textColor")
    @classmethod
    def check_text_color(cls, v: str) -> str:
        normalized = v.strip().upper()
        if normalized not in ALLOWED_TEXT_COLOR_HEXES:
            raise ValueError(
                f"textColor {v!r} is not in high-contrast allowlist: {sorted(ALLOWED_TEXT_COLOR_HEXES)}"
            )
        return normalized

    @field_validator("headingColor")
    @classmethod
    def check_heading_color(cls, v: str) -> str:
        normalized = v.strip().upper()
        if normalized not in ALLOWED_HEADING_COLOR_HEXES:
            raise ValueError(
                f"headingColor {v!r} is not in high-contrast allowlist: {sorted(ALLOWED_HEADING_COLOR_HEXES)}"
            )
        return normalized


class ResumeVariant(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=100)
    targetRole: str | None = Field(default=None, max_length=120)
    hiddenSectionIds: list[str] = Field(default_factory=list, max_length=50)
    hiddenEntryIds: list[str] = Field(default_factory=list, max_length=250)
    hiddenBulletIds: list[str] = Field(default_factory=list, max_length=1000)
    sectionOrder: list[str] = Field(default_factory=list, max_length=50)
    sectionTitles: dict[str, str] = Field(default_factory=dict)
    theme: ThemeConfig | None = None
    updatedAt: datetime = Field(default_factory=_utcnow)

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str) -> str:
        cleaned = _reject_control_chars(v).strip()
        if not cleaned:
            raise ValueError("Variant name cannot be empty")
        return cleaned

    @field_validator("targetRole")
    @classmethod
    def check_target_role(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = _reject_control_chars(v).strip()
        return cleaned or None

    @field_validator("sectionTitles")
    @classmethod
    def check_section_titles(cls, mapping: dict[str, str]) -> dict[str, str]:
        cleaned: dict[str, str] = {}
        for sec_id, title in mapping.items():
            k = _reject_control_chars(sec_id).strip()
            val = _reject_control_chars(title).strip()
            if k and val:
                if len(val) > 80:
                    raise ValueError("Override section title exceeds 80 characters")
                cleaned[k] = val
        return cleaned


class Snapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=120)
    profileId: str = Field(min_length=1, max_length=64)
    variantId: str | None = Field(default=None, max_length=64)
    profile: MasterProfile
    variant: ResumeVariant | None = None
    theme: ThemeConfig
    createdAt: datetime = Field(default_factory=_utcnow)


class CompileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: MasterProfile
    variant: ResumeVariant | None = None
    theme: ThemeConfig = Field(default_factory=ThemeConfig)
    includeTex: bool = False


class CompileResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sha256: str
    pageCount: int = Field(ge=1)
    pdfUrl: str
    cached: bool
    compileTimeMs: int = Field(ge=0)
    warnings: list[str] = Field(default_factory=list)
    texSource: str | None = None


class AtsCheckItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    category: AtsCategory
    severity: AtsSeverity
    title: str
    detail: str
    sectionId: str | None = None
    entryId: str | None = None


class AtsCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: MasterProfile
    variant: ResumeVariant | None = None
    theme: ThemeConfig = Field(default_factory=ThemeConfig)
    jobDescription: str | None = Field(default=None, max_length=15_000)


class AtsCheckResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    score: int = Field(ge=0, le=100)
    grade: AtsGrade
    pageCount: int = Field(ge=0)
    wordCount: int = Field(ge=0)
    extractionSuccess: bool
    extractedTextPreview: str
    checks: list[AtsCheckItem] = Field(default_factory=list)
    keywordsMatched: list[str] = Field(default_factory=list)
    keywordsMissing: list[str] = Field(default_factory=list)


class JsonPatchOperation(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    op: JsonPatchOp
    path: str = Field(min_length=1, max_length=256)
    value: JsonValue = None
    fromPath: str | None = Field(default=None, alias="from", max_length=256)

    @field_validator("path")
    @classmethod
    def check_path(cls, v: str) -> str:
        if not v.startswith("/"):
            raise ValueError("JSON Pointer path must start with '/'")
        return v

    @model_validator(mode="after")
    def check_op_requirements(self) -> "JsonPatchOperation":
        if self.op in ("move", "copy") and not self.fromPath:
            raise ValueError(f"Operation '{self.op}' requires 'from' path")
        if self.fromPath is not None and not self.fromPath.startswith("/"):
            raise ValueError("JSON Pointer 'from' path must start with '/'")
        return self


class AiPatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consentGranted: bool
    task: AiTaskType
    profile: MasterProfile
    variant: ResumeVariant | None = None
    jobDescription: str | None = Field(default=None, max_length=15_000)
    targetSectionId: str | None = Field(default=None, max_length=64)
    userInstructions: str | None = Field(default=None, max_length=1000)

    @field_validator("consentGranted")
    @classmethod
    def require_explicit_consent(cls, v: bool) -> bool:
        if not v:
            raise ValueError("Explicit AI consent (consentGranted=true) is required")
        return v


class AiPatchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: str
    model: str
    summary: str
    patches: list[JsonPatchOperation] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
