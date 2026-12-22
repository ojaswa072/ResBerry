from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


@dataclass(frozen=True)
class FontSpec:
    id: str
    label: str
    fontspec_name: str
    pdflatex_package: str
    category: Literal["sans", "serif"]


@dataclass(frozen=True)
class ColorSpec:
    hex: str
    label: str
    contrast_on_white: float


ALLOWED_FONTS: tuple[FontSpec, ...] = (
    FontSpec(
        id="tex_gyre_heros",
        label="TeX Gyre Heros (Sans — Helvetica metric)",
        fontspec_name="TeX Gyre Heros",
        pdflatex_package="tgheros",
        category="sans",
    ),
    FontSpec(
        id="carlito",
        label="Carlito (Sans — Calibri metric)",
        fontspec_name="Carlito",
        pdflatex_package="carlito",
        category="sans",
    ),
    FontSpec(
        id="liberation_sans",
        label="Liberation Sans (Sans — Arial metric)",
        fontspec_name="Liberation Sans",
        pdflatex_package="helvet",
        category="sans",
    ),
    FontSpec(
        id="latin_modern_sans",
        label="Latin Modern Sans",
        fontspec_name="Latin Modern Sans",
        pdflatex_package="lmodern",
        category="sans",
    ),
    FontSpec(
        id="tex_gyre_termes",
        label="TeX Gyre Termes (Serif — Times metric)",
        fontspec_name="TeX Gyre Termes",
        pdflatex_package="tgtermes",
        category="serif",
    ),
    FontSpec(
        id="tex_gyre_pagella",
        label="TeX Gyre Pagella (Serif — Palatino metric)",
        fontspec_name="TeX Gyre Pagella",
        pdflatex_package="tgpagella",
        category="serif",
    ),
    FontSpec(
        id="caladea",
        label="Caladea (Serif — Cambria metric)",
        fontspec_name="Caladea",
        pdflatex_package="caladea",
        category="serif",
    ),
    FontSpec(
        id="latin_modern_roman",
        label="Latin Modern Roman (Serif)",
        fontspec_name="Latin Modern Roman",
        pdflatex_package="lmodern",
        category="serif",
    ),
    FontSpec(
        id="lato",
        label="Lato (Sans — Modern Humanist)",
        fontspec_name="Lato",
        pdflatex_package="lato",
        category="sans",
    ),
    FontSpec(
        id="roboto",
        label="Roboto (Sans — Geometric Neo-Grotesque)",
        fontspec_name="Roboto",
        pdflatex_package="roboto",
        category="sans",
    ),
    FontSpec(
        id="open_sans",
        label="Open Sans (Sans — Recruiter Favorite)",
        fontspec_name="Open Sans",
        pdflatex_package="opensans",
        category="sans",
    ),
    FontSpec(
        id="eb_garamond",
        label="EB Garamond (Serif — Editorial Classic)",
        fontspec_name="EB Garamond 12",
        pdflatex_package="ebgaramond",
        category="serif",
    ),
)

ALLOWED_FONT_BY_ID: dict[str, FontSpec] = {font.id: font for font in ALLOWED_FONTS}

# All colors meet WCAG AAA (>= 7:1 on #FFFFFF) and remain crisp in grayscale printing.
ALLOWED_TEXT_COLORS: tuple[ColorSpec, ...] = (
    ColorSpec(hex="#111827", label="Ink Black (17.7:1)", contrast_on_white=17.7),
    ColorSpec(hex="#0F172A", label="Midnight Slate (18.0:1)", contrast_on_white=18.0),
    ColorSpec(hex="#1F2937", label="Charcoal (14.7:1)", contrast_on_white=14.7),
)

ALLOWED_HEADING_COLORS: tuple[ColorSpec, ...] = (
    ColorSpec(hex="#111827", label="Ink Black (17.7:1)", contrast_on_white=17.7),
    ColorSpec(hex="#1E3A5F", label="Deep Navy (11.4:1)", contrast_on_white=11.4),
    ColorSpec(hex="#14532D", label="Forest Slate (9.6:1)", contrast_on_white=9.6),
    ColorSpec(hex="#374151", label="Graphite (10.3:1)", contrast_on_white=10.3),
    ColorSpec(hex="#4C1D95", label="Deep Indigo (10.6:1)", contrast_on_white=10.6),
    ColorSpec(hex="#7C2D12", label="Deep Burgundy (9.2:1)", contrast_on_white=9.2),
)

ALLOWED_TEXT_COLOR_HEXES: frozenset[str] = frozenset(c.hex for c in ALLOWED_TEXT_COLORS)
ALLOWED_HEADING_COLOR_HEXES: frozenset[str] = frozenset(
    c.hex for c in ALLOWED_HEADING_COLORS
)

ALLOWED_TEMPLATES: tuple[str, ...] = ("classic", "modern_minimal", "executive")

FONT_SIZE_PT_BOUNDS: tuple[float, float] = (9.2, 11.5)
LINE_HEIGHT_BOUNDS: tuple[float, float] = (1.05, 1.35)
MARGIN_IN_BOUNDS: tuple[float, float] = (0.35, 1.0)
SECTION_GAP_PT_BOUNDS: tuple[float, float] = (4.0, 18.0)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "ATS LaTeX Resume Builder"
    api_prefix: str = "/api/v1"
    database_url: str = "sqlite:////data/resume_builder.db"
    compiler_url: str = "http://compiler:8001"
    compiler_timeout_seconds: float = Field(default=12.0, ge=2.0, le=30.0)
    allowed_origins: str = "http://localhost:5173,http://localhost:8080"
    max_upload_bytes: int = Field(default=2_097_152, ge=16_384, le=10_485_760)
    pdf_cache_dir: str = "/tmp/resume_pdf_cache"
    pdf_cache_max_bytes: int = Field(
        default=350_000_000, ge=1_048_576, le=5_000_000_000
    )

    ai_provider: str = ""
    ai_api_key: str = ""
    ai_model: str = ""
    ai_base_url: str = ""

    @field_validator("ai_provider")
    @classmethod
    def validate_ai_provider(cls, value: str) -> str:
        normalized = value.strip().lower()
        allowed = {"", "openai", "anthropic", "openai_compatible"}
        if normalized not in allowed:
            raise ValueError(
                f"AI_PROVIDER must be one of {sorted(allowed)}, got {value!r}"
            )
        return normalized

    @property
    def cors_origins(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ]

    @property
    def ai_enabled(self) -> bool:
        return bool(self.ai_provider and self.ai_api_key and self.ai_model)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
