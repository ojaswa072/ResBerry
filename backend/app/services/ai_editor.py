from __future__ import annotations

import copy
import json
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

import httpx
import jsonpatch

from backend.app.config import Settings
from backend.app.schemas import (
    AiPatchRequest,
    JsonPatchOperation,
    JsonValue,
    MasterProfile,
    ResumeVariant,
)

# Strictly allowlisted RFC 6902 JSON Pointer prefixes (never allow id/schemaVersion/raw tex/root).
ALLOWED_POINTER_PREFIXES: tuple[str, ...] = (
    "/profile/headline",
    "/profile/sections",
    "/variant/targetRole",
    "/variant/hiddenSectionIds",
    "/variant/hiddenEntryIds",
    "/variant/hiddenBulletIds",
    "/variant/sectionOrder",
    "/variant/sectionTitles",
)

FORBIDDEN_POINTER_TOKENS: frozenset[str] = frozenset(
    {"__proto__", "constructor", "prototype", "__class__", "__dict__"}
)


class AiNotConfiguredError(RuntimeError):
    """Raised when AI_PROVIDER/AI_API_KEY/AI_MODEL are not configured (HTTP 501)."""


class AiConsentRequiredError(ValueError):
    """Raised when consentGranted is not explicitly True."""


class DisallowedPatchError(ValueError):
    """Raised when an RFC 6902 patch touches a disallowed path or produces invalid schema."""


@dataclass(frozen=True)
class PatchDiffItem:
    op: str
    path: str
    before: JsonValue
    after: JsonValue
    description: str


@dataclass(frozen=True)
class AiPatchResult:
    provider: str
    model: str
    summary: str
    patches: list[JsonPatchOperation]
    diffs: list[PatchDiffItem]
    patched_profile: MasterProfile
    patched_variant: ResumeVariant | None
    warnings: list[str]


LlmCaller = Callable[[Settings, str, str], Awaitable[str]]


def validate_patch_pointer(pointer: str) -> None:
    if not pointer.startswith("/") or pointer == "/":
        raise DisallowedPatchError(f"Disallowed JSON Pointer path: {pointer!r}")

    segments = pointer.split("/")[1:]
    for seg in segments:
        if seg in FORBIDDEN_POINTER_TOKENS:
            raise DisallowedPatchError(f"Forbidden pointer segment in path: {pointer!r}")

    for prefix in ALLOWED_POINTER_PREFIXES:
        if pointer == prefix or pointer.startswith(prefix + "/"):
            return

    raise DisallowedPatchError(
        f"Pointer path {pointer!r} is outside allowed resume edit prefixes"
    )


def _resolve_pointer_value(doc: dict[str, object], pointer: str) -> JsonValue:
    parts = [
        p.replace("~1", "/").replace("~0", "~")
        for p in pointer.lstrip("/").split("/")
    ]
    cur: object = doc
    for part in parts:
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        elif isinstance(cur, list) and part.isdigit():
            idx = int(part)
            if 0 <= idx < len(cur):
                cur = cur[idx]
            else:
                return None
        else:
            return None
    return cur  # type: ignore[return-value]


def apply_and_validate_patches(
    *,
    profile: MasterProfile,
    variant: ResumeVariant | None,
    patches: list[JsonPatchOperation],
) -> tuple[MasterProfile, ResumeVariant | None, list[PatchDiffItem]]:
    if not patches:
        return profile, variant, []

    if len(patches) > 40:
        raise DisallowedPatchError("Patch exceeds maximum 40 operations")

    base_doc: dict[str, object] = {
        "profile": profile.model_dump(mode="json"),
        "variant": variant.model_dump(mode="json") if variant is not None else None,
    }

    ops_dicts: list[dict[str, object]] = []
    for op in patches:
        validate_patch_pointer(op.path)
        if op.path.startswith("/variant/") and variant is None:
            raise DisallowedPatchError(
                "Cannot patch /variant when no active ResumeVariant was provided"
            )
        if op.fromPath is not None:
            validate_patch_pointer(op.fromPath)
            if op.fromPath.startswith("/variant/") and variant is None:
                raise DisallowedPatchError(
                    "Cannot copy/move from /variant when no active ResumeVariant was provided"
                )

        op_dict: dict[str, object] = {"op": op.op, "path": op.path}
        if op.op in ("add", "replace", "test"):
            op_dict["value"] = op.value
        if op.op in ("move", "copy") and op.fromPath is not None:
            op_dict["from"] = op.fromPath
        ops_dicts.append(op_dict)

    working_copy = copy.deepcopy(base_doc)
    try:
        patched_doc = jsonpatch.apply_patch(working_copy, ops_dicts, in_place=False)
    except (jsonpatch.JsonPatchException, TypeError, ValueError) as exc:
        raise DisallowedPatchError(f"Invalid RFC 6902 patch application: {exc}") from exc

    try:
        patched_profile = MasterProfile.model_validate(patched_doc["profile"])
        patched_variant = (
            ResumeVariant.model_validate(patched_doc["variant"])
            if patched_doc.get("variant") is not None
            else None
        )
    except Exception as exc:
        raise DisallowedPatchError(
            f"Patched document failed Pydantic v2 schema validation: {exc}"
        ) from exc

    diffs: list[PatchDiffItem] = []
    for op in patches:
        before_val = _resolve_pointer_value(base_doc, op.path)
        after_val = (
            None if op.op == "remove" else _resolve_pointer_value(patched_doc, op.path)
        )
        diffs.append(
            PatchDiffItem(
                op=op.op,
                path=op.path,
                before=before_val,
                after=after_val,
                description=f"{op.op.upper()} {op.path}",
            )
        )

    return patched_profile, patched_variant, diffs


def _build_prompts(request: AiPatchRequest) -> tuple[str, str]:
    system_prompt = (
        "You are an ATS resume editor. Return ONLY a JSON object with keys "
        "'summary' (string) and 'patches' (an RFC 6902 JSON Patch array). "
        "STRICT RULES:\n"
        "1. NEVER emit raw LaTeX or HTML.\n"
        "2. NEVER fabricate metrics, job titles, employers, degrees, dates, or skills.\n"
        "3. Only use JSON Pointer paths under /profile/headline, /profile/sections, "
        "/variant/targetRole, /variant/hiddenSectionIds, /variant/hiddenEntryIds, "
        "/variant/hiddenBulletIds, /variant/sectionOrder, or /variant/sectionTitles.\n"
        "4. Preserve factual accuracy; tighten wording or reorder/hide existing items."
    )
    user_payload = {
        "task": request.task,
        "targetSectionId": request.targetSectionId,
        "userInstructions": request.userInstructions,
        "jobDescription": request.jobDescription,
        "document": {
            "profile": request.profile.model_dump(mode="json"),
            "variant": request.variant.model_dump(mode="json") if request.variant else None,
        },
    }
    return system_prompt, json.dumps(user_payload, ensure_ascii=False)


async def _default_llm_call(
    settings: Settings,
    system_prompt: str,
    user_prompt: str,
) -> str:
    provider = settings.ai_provider
    timeout = httpx.Timeout(30.0)

    if provider in ("openai", "openai_compatible"):
        base = settings.ai_base_url.strip().rstrip("/") or "https://api.openai.com/v1"
        url = f"{base}/chat/completions"
        headers = {
            "Authorization": f"Bearer {settings.ai_api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": settings.ai_model,
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            raise RuntimeError(f"AI provider error ({resp.status_code}): {resp.text[:300]}")
        data = resp.json()
        return str(data["choices"][0]["message"]["content"])

    if provider == "anthropic":
        base = settings.ai_base_url.strip().rstrip("/") or "https://api.anthropic.com/v1"
        url = f"{base}/messages"
        headers = {
            "x-api-key": settings.ai_api_key,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
        }
        payload = {
            "model": settings.ai_model,
            "max_tokens": 2048,
            "temperature": 0.2,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
        }
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            raise RuntimeError(f"Anthropic error ({resp.status_code}): {resp.text[:300]}")
        data = resp.json()
        blocks = data.get("content", [])
        text_parts = [b.get("text", "") for b in blocks if b.get("type") == "text"]
        return "\n".join(text_parts)

    raise AiNotConfiguredError(f"Unsupported AI provider: {provider!r}")


def _extract_json_payload(raw_text: str) -> tuple[str, list[JsonPatchOperation]]:
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"AI provider returned invalid JSON: {exc}") from exc
    if isinstance(parsed, list):
        summary = "AI proposed RFC 6902 resume edits."
        raw_ops = parsed
    elif isinstance(parsed, dict):
        summary = str(parsed.get("summary") or "AI proposed RFC 6902 resume edits.")
        raw_ops = parsed.get("patches", [])
        if not isinstance(raw_ops, list):
            raise DisallowedPatchError("AI response 'patches' must be a JSON array")
    else:
        raise DisallowedPatchError("AI response must be a JSON object or JSON Patch array")

    ops = [JsonPatchOperation.model_validate(item) for item in raw_ops]
    return summary, ops


async def generate_ai_patch(
    *,
    settings: Settings,
    request: AiPatchRequest,
    llm_caller: LlmCaller | None = None,
) -> AiPatchResult:
    if not request.consentGranted:
        raise AiConsentRequiredError("Explicit user consent is required for AI features.")
    if not settings.ai_enabled:
        raise AiNotConfiguredError(
            "AI editing is disabled. Configure AI_PROVIDER, AI_API_KEY, and AI_MODEL to enable."
        )

    system_prompt, user_prompt = _build_prompts(request)
    caller = llm_caller or _default_llm_call
    raw_output = await caller(settings, system_prompt, user_prompt)
    summary, ops = _extract_json_payload(raw_output)

    patched_profile, patched_variant, diffs = apply_and_validate_patches(
        profile=request.profile,
        variant=request.variant,
        patches=ops,
    )

    return AiPatchResult(
        provider=settings.ai_provider,
        model=settings.ai_model,
        summary=summary,
        patches=ops,
        diffs=diffs,
        patched_profile=patched_profile,
        patched_variant=patched_variant,
        warnings=[
            "Review every proposed patch carefully; verify all facts before applying."
        ],
    )
