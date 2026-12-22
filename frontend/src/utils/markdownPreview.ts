import React from "react";

export type InlineNode =
  | { kind: "text"; text: string }
  | { kind: "bold"; children: InlineNode[] }
  | { kind: "italic"; children: InlineNode[] }
  | { kind: "link"; children: InlineNode[]; url: string };

export function validateSafePreviewUrl(rawUrl: string): string | null {
  const cleaned = rawUrl.trim();
  if (!cleaned || /\s/.test(cleaned)) {
    return null;
  }
  const lower = cleaned.toLowerCase();
  if (lower.startsWith("mailto:")) {
    const addr = cleaned.slice("mailto:".length);
    return addr.includes("@") && !addr.startsWith("@") && !addr.endsWith("@")
      ? cleaned
      : null;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function findClosingMarker(text: string, start: number, marker: string): number {
  const len = marker.length;
  for (let idx = start; idx <= text.length - len; idx += 1) {
    if (text.slice(idx, idx + len) === marker) {
      if (idx > start && !/\s/.test(text[idx - 1])) {
        return idx;
      }
    }
  }
  return -1;
}

function parseLink(
  text: string,
  start: number
): { node: InlineNode; nextIdx: number } | null {
  const closeBracket = text.indexOf("]", start + 1);
  if (closeBracket <= start + 1) {
    return null;
  }
  if (closeBracket + 1 >= text.length || text[closeBracket + 1] !== "(") {
    return null;
  }
  const labelRaw = text.slice(start + 1, closeBracket);
  if (labelRaw.includes("\n") || labelRaw.includes("[")) {
    return null;
  }

  const urlStart = closeBracket + 2;
  let depth = 1;
  let idx = urlStart;
  while (idx < text.length && depth > 0) {
    const ch = text[idx];
    if (ch === "\n" || ch === "\r") {
      return null;
    }
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        break;
      }
    }
    idx += 1;
  }
  if (depth !== 0) {
    return null;
  }

  const safeUrl = validateSafePreviewUrl(text.slice(urlStart, idx));
  if (!safeUrl) {
    return null;
  }

  return {
    node: {
      kind: "link",
      children: parseInlineMarkdown(labelRaw, false),
      url: safeUrl,
    },
    nextIdx: idx + 1,
  };
}

export function parseInlineMarkdown(
  text: string,
  allowLinks = true
): InlineNode[] {
  const cleaned = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const nodes: InlineNode[] = [];
  let buf = "";

  const flush = (): void => {
    if (buf.length > 0) {
      nodes.push({ kind: "text", text: buf });
      buf = "";
    }
  };

  let idx = 0;
  while (idx < cleaned.length) {
    if (allowLinks && cleaned[idx] === "[") {
      const parsed = parseLink(cleaned, idx);
      if (parsed) {
        flush();
        nodes.push(parsed.node);
        idx = parsed.nextIdx;
        continue;
      }
    }

    if (cleaned.slice(idx, idx + 2) === "**") {
      if (idx + 2 < cleaned.length && !/\s/.test(cleaned[idx + 2])) {
        const closeIdx = findClosingMarker(cleaned, idx + 2, "**");
        if (closeIdx !== -1) {
          flush();
          nodes.push({
            kind: "bold",
            children: parseInlineMarkdown(
              cleaned.slice(idx + 2, closeIdx),
              allowLinks
            ),
          });
          idx = closeIdx + 2;
          continue;
        }
      }
    }

    if (cleaned[idx] === "*") {
      if (
        idx + 1 < cleaned.length &&
        !/\s/.test(cleaned[idx + 1]) &&
        cleaned[idx + 1] !== "*"
      ) {
        const closeIdx = findClosingMarker(cleaned, idx + 1, "*");
        if (closeIdx !== -1) {
          flush();
          nodes.push({
            kind: "italic",
            children: parseInlineMarkdown(
              cleaned.slice(idx + 1, closeIdx),
              allowLinks
            ),
          });
          idx = closeIdx + 1;
          continue;
        }
      }
    }

    buf += cleaned[idx];
    idx += 1;
  }

  flush();
  return nodes;
}

function renderNodesList(
  nodes: InlineNode[],
  keyPrefix: string
): React.ReactNode[] {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (node.kind) {
      case "text":
        return node.text;
      case "bold":
        return React.createElement(
          "strong",
          { key },
          renderNodesList(node.children, key)
        );
      case "italic":
        return React.createElement(
          "em",
          { key },
          renderNodesList(node.children, key)
        );
      case "link":
        return React.createElement(
          "a",
          {
            key,
            href: node.url,
            target: "_blank",
            rel: "noopener noreferrer",
          },
          renderNodesList(node.children, key)
        );
    }
  });
}

export function renderMarkdownNodes(text: string): React.ReactNode[] {
  return renderNodesList(parseInlineMarkdown(text, true), "md");
}
