import type { MasterProfile } from "../types/resume";
import { validateSafePreviewUrl } from "./markdownPreview";

function validateHttpUrl(raw?: string | null): string | null {
  if (!raw?.trim()) {
    return null;
  }
  const safe = validateSafePreviewUrl(raw);
  if (!safe || safe.toLowerCase().startsWith("mailto:")) {
    return null;
  }
  return safe;
}

/**
 * Strips incomplete in-progress draft rows (blank bullets, untitled entries,
 * invalid/incomplete URLs) strictly from outbound API payloads without mutating
 * the user's editable state.
 */
export function toCompilableProfile(profile: MasterProfile): MasterProfile {
  return {
    ...profile,
    links: profile.links
      .filter((lnk) => lnk.label.trim().length > 0)
      .flatMap((lnk) => {
        const safe = validateSafePreviewUrl(lnk.url);
        return safe ? [{ ...lnk, label: lnk.label.trim(), url: safe }] : [];
      }),
    sections: profile.sections.map((sec) => ({
      ...sec,
      title: sec.title.trim() || "Section",
      entries: sec.entries
        .filter((entry) => entry.title.trim().length > 0)
        .map((entry) => ({
          ...entry,
          title: entry.title.trim(),
          url: validateHttpUrl(entry.url),
          bullets: entry.bullets
            .filter((b) => b.text.trim().length > 0)
            .map((b) => ({ ...b, text: b.text.trim() })),
        })),
      skillGroups: sec.skillGroups
        .filter((grp) => grp.category.trim().length > 0)
        .map((grp) => ({
          ...grp,
          category: grp.category.trim(),
          items: grp.items.map((item) => item.trim()).filter(Boolean),
        })),
    })),
  };
}
