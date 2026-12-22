from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import quote, urlsplit, urlunsplit

# Strip ASCII control chars except \n and \t (which are normalized separately).
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_WHITESPACE_RUN_RE = re.compile(r"[ \t\r\n]+")

# Single-pass regex escaper for LaTeX special characters.
_LATEX_SPECIAL_RE = re.compile(r"([\\{}%&$#_~^])")
_LATEX_ESCAPE_MAP: dict[str, str] = {
    "\\": r"\textbackslash{}",
    "{": r"\{",
    "}": r"\}",
    "%": r"\%",
    "&": r"\&",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}

_ALLOWED_URL_SCHEMES: frozenset[str] = frozenset({"https", "http", "mailto"})
_WINDOWS_RESERVED_FILENAMES: frozenset[str] = frozenset(
    {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{i}" for i in range(1, 10)),
        *(f"LPT{i}" for i in range(1, 10)),
    }
)


@dataclass(frozen=True)
class TextNode:
    text: str


@dataclass(frozen=True)
class BoldNode:
    children: tuple[InlineNode, ...]


@dataclass(frozen=True)
class ItalicNode:
    children: tuple[InlineNode, ...]


@dataclass(frozen=True)
class LinkNode:
    children: tuple[InlineNode, ...]
    url: str


InlineNode = TextNode | BoldNode | ItalicNode | LinkNode


def strip_control_chars(value: str) -> str:
    return _CONTROL_CHAR_RE.sub("", value)


def escape_latex_plain(value: str, *, preserve_paragraphs: bool = False) -> str:
    cleaned = strip_control_chars(value).replace("\r\n", "\n").replace("\r", "\n")
    if not preserve_paragraphs:
        normalized = _WHITESPACE_RUN_RE.sub(" ", cleaned).strip()
        return _LATEX_SPECIAL_RE.sub(
            lambda m: _LATEX_ESCAPE_MAP[m.group(1)],
            normalized,
        )

    paragraphs = [
        _WHITESPACE_RUN_RE.sub(" ", part).strip()
        for part in re.split(r"\n\s*\n", cleaned)
    ]
    escaped_paragraphs = [
        _LATEX_SPECIAL_RE.sub(lambda m: _LATEX_ESCAPE_MAP[m.group(1)], p)
        for p in paragraphs
        if p
    ]
    return "\n\n".join(escaped_paragraphs)


def sanitize_url(raw_url: str, *, allow_mailto: bool = True) -> str:
    cleaned = strip_control_chars(raw_url).strip()
    if not cleaned:
        raise ValueError("URL cannot be empty")
    if any(ch.isspace() for ch in cleaned):
        raise ValueError("URL must not contain whitespace")

    parsed = urlsplit(cleaned)
    scheme = parsed.scheme.lower()
    allowed = _ALLOWED_URL_SCHEMES if allow_mailto else frozenset({"https", "http"})
    if scheme not in allowed:
        raise ValueError(f"Disallowed URL scheme: {scheme!r}")

    if scheme == "mailto":
        address = parsed.path.strip()
        if "@" not in address or address.startswith("@") or address.endswith("@"):
            raise ValueError("Invalid mailto address")
        safe_addr = quote(address, safe="@._+-")
        return f"mailto:{safe_addr}"

    if not parsed.netloc:
        raise ValueError("HTTP(S) URL must include a host")
    if "\\" in cleaned or "{" in cleaned or "}" in cleaned:
        # Percent-encode unsafe TeX delimiters inside path/query/fragment below;
        # reject backslashes or braces inside the host/authority itself.
        if any(bad in parsed.netloc for bad in ("\\", "{", "}", "<", ">", '"')):
            raise ValueError("Invalid characters in URL host")

    safe_netloc = quote(parsed.netloc, safe=".:[]-@")
    safe_path = quote(parsed.path, safe="/:@-._~!$&'()*+,;=%")
    safe_query = quote(parsed.query, safe=":@-._~!$&'()*+,;=/?%")
    safe_fragment = quote(parsed.fragment, safe=":@-._~!$&'()*+,;=/?%")
    return urlunsplit((scheme, safe_netloc, safe_path, safe_query, safe_fragment))


def escape_href_url(safe_url: str) -> str:
    # URLs are already validated & percent-encoded for braces/backslash/spaces;
    # escape % and # for hyperref so they are never interpreted as TeX comment/param.
    return safe_url.replace("%", r"\%").replace("#", r"\#")


def _find_closing_marker(text: str, start: int, marker: str) -> int:
    marker_len = len(marker)
    idx = start
    while idx <= len(text) - marker_len:
        if text[idx : idx + marker_len] == marker:
            # Avoid empty markers and require non-whitespace right before closing marker.
            if idx > start and not text[idx - 1].isspace():
                # For single '*', do not consume the first '*' of '**' unless closing '***'
                if marker == "*" and idx + 1 < len(text) and text[idx + 1] == "*":
                    # Look if it's '***' (italic inside bold): allow if inner close
                    return idx
                return idx
        idx += 1
    return -1


def _parse_link(text: str, start: int) -> tuple[LinkNode, int] | None:
    # Match [label](url) without spanning newlines.
    close_bracket = text.find("]", start + 1)
    if close_bracket <= start + 1:
        return None
    if close_bracket + 1 >= len(text) or text[close_bracket + 1] != "(":
        return None

    label_raw = text[start + 1 : close_bracket]
    if "\n" in label_raw or "[" in label_raw:
        return None

    url_start = close_bracket + 2
    paren_depth = 1
    idx = url_start
    while idx < len(text) and paren_depth > 0:
        ch = text[idx]
        if ch in ("\n", "\r"):
            return None
        if ch == "(":
            paren_depth += 1
        elif ch == ")":
            paren_depth -= 1
            if paren_depth == 0:
                break
        idx += 1

    if paren_depth != 0:
        return None

    raw_url = text[url_start:idx]
    try:
        safe_url = sanitize_url(raw_url, allow_mailto=True)
    except ValueError:
        return None

    label_nodes = parse_inline_markdown(label_raw, allow_links=False)
    return LinkNode(children=label_nodes, url=safe_url), idx + 1


def parse_inline_markdown(text: str, *, allow_links: bool = True) -> tuple[InlineNode, ...]:
    cleaned = strip_control_chars(text).replace("\r\n", "\n").replace("\r", "\n")
    nodes: list[InlineNode] = []
    buf: list[str] = []

    def flush_buf() -> None:
        if buf:
            nodes.append(TextNode(text="".join(buf)))
            buf.clear()

    idx = 0
    length = len(cleaned)
    while idx < length:
        if allow_links and cleaned[idx] == "[":
            parsed_link = _parse_link(cleaned, idx)
            if parsed_link is not None:
                flush_buf()
                link_node, next_idx = parsed_link
                nodes.append(link_node)
                idx = next_idx
                continue

        if cleaned[idx : idx + 2] == "**":
            if idx + 2 < length and not cleaned[idx + 2].isspace():
                close_idx = _find_closing_marker(cleaned, idx + 2, "**")
                if close_idx != -1:
                    flush_buf()
                    inner = cleaned[idx + 2 : close_idx]
                    children = parse_inline_markdown(inner, allow_links=allow_links)
                    nodes.append(BoldNode(children=children))
                    idx = close_idx + 2
                    continue

        if cleaned[idx] == "*":
            if idx + 1 < length and not cleaned[idx + 1].isspace() and cleaned[idx + 1] != "*":
                close_idx = _find_closing_marker(cleaned, idx + 1, "*")
                if close_idx != -1:
                    flush_buf()
                    inner = cleaned[idx + 1 : close_idx]
                    children = parse_inline_markdown(inner, allow_links=allow_links)
                    nodes.append(ItalicNode(children=children))
                    idx = close_idx + 1
                    continue

        buf.append(cleaned[idx])
        idx += 1

    flush_buf()
    return tuple(nodes)


def _render_inline_nodes(nodes: tuple[InlineNode, ...], *, preserve_paragraphs: bool) -> str:
    parts: list[str] = []
    for node in nodes:
        if isinstance(node, TextNode):
            if preserve_paragraphs:
                # Preserve double newlines as LaTeX paragraph breaks while escaping plain runs.
                chunks = re.split(r"(\n\s*\n)", node.text)
                for chunk in chunks:
                    if re.fullmatch(r"\n\s*\n", chunk):
                        parts.append("\n\n")
                    else:
                        normalized = _WHITESPACE_RUN_RE.sub(" ", chunk)
                        parts.append(
                            _LATEX_SPECIAL_RE.sub(
                                lambda m: _LATEX_ESCAPE_MAP[m.group(1)],
                                normalized,
                            )
                        )
            else:
                normalized = _WHITESPACE_RUN_RE.sub(" ", node.text)
                parts.append(
                    _LATEX_SPECIAL_RE.sub(
                        lambda m: _LATEX_ESCAPE_MAP[m.group(1)],
                        normalized,
                    )
                )
        elif isinstance(node, BoldNode):
            inner = _render_inline_nodes(node.children, preserve_paragraphs=False).strip()
            parts.append(rf"\textbf{{{inner}}}")
        elif isinstance(node, ItalicNode):
            inner = _render_inline_nodes(node.children, preserve_paragraphs=False).strip()
            parts.append(rf"\textit{{{inner}}}")
        elif isinstance(node, LinkNode):
            inner = _render_inline_nodes(node.children, preserve_paragraphs=False).strip()
            parts.append(rf"\href{{{escape_href_url(node.url)}}}{{{inner}}}")
    return "".join(parts)


def render_inline_markdown(value: str, *, preserve_paragraphs: bool = False) -> str:
    nodes = parse_inline_markdown(value, allow_links=True)
    rendered = _render_inline_nodes(nodes, preserve_paragraphs=preserve_paragraphs)
    return rendered.strip()


def sanitize_filename(raw_name: str, *, default: str = "resume", extension: str = "") -> str:
    cleaned = strip_control_chars(raw_name)
    ascii_name = (
        unicodedata.normalize("NFKD", cleaned)
        .encode("ascii", "ignore")
        .decode("ascii")
    )
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", ascii_name)
    slug = re.sub(r"-{2,}", "-", slug).strip(".-_ ")
    if not slug or slug.upper() in _WINDOWS_RESERVED_FILENAMES:
        slug = default
    slug = slug[:64].rstrip(".-_ ") or default
    if slug.upper() in _WINDOWS_RESERVED_FILENAMES:
        slug = f"{default}-file"

    ext = extension.strip().lstrip(".")
    if ext:
        ext_clean = re.sub(r"[^A-Za-z0-9]+", "", ext)
        if ext_clean:
            return f"{slug}.{ext_clean}"
    return slug
