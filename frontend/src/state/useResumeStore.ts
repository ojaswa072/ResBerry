import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  MasterProfile,
  ResumeSection,
  ResumeVariant,
  ThemeConfig,
} from "../types/resume";

export type TargetPagesMode = "1" | "2" | "auto";
export type ColorSchemePreference = "system" | "light" | "dark";

interface StoredWorkspaceState {
  profile: MasterProfile;
  variants: ResumeVariant[];
  activeVariantId: string | null;
  theme: ThemeConfig;
  lowBandwidthMode: boolean;
  targetPages: TargetPagesMode;
  colorScheme: ColorSchemePreference;
}

const STORAGE_KEY = "ats_latex_resume_workspace_v1";
const MAX_UNDO_STACK = 20;

export function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_THEME: ThemeConfig = {
  templateId: "classic",
  fontId: "tex_gyre_heros",
  fontSizePt: 10.5,
  lineHeight: 1.15,
  marginTopIn: 0.55,
  marginBottomIn: 0.55,
  marginLeftIn: 0.6,
  marginRightIn: 0.6,
  sectionGapPt: 9.0,
  textColor: "#111827",
  headingColor: "#1E3A5F",
  paperSize: "letter",
  showLinksUnderline: false,
};

export function createStarterProfile(): MasterProfile {
  return {
    id: createId("prof"),
    schemaVersion: 1,
    fullName: "Jordan Taylor",
    headline: "Senior Software Engineer",
    email: "jordan.taylor@example.com",
    phone: "",
    location: "Seattle, WA",
    links: [
      {
        id: createId("lnk"),
        label: "GitHub",
        url: "https://github.com/jordantaylor",
      },
      {
        id: createId("lnk"),
        label: "LinkedIn",
        url: "https://linkedin.com/in/jordantaylor",
      },
    ],
    sections: [
      {
        id: "sec_summary",
        kind: "summary",
        title: "Summary",
        summaryText:
          "Systems-focused software engineer with **6+ years** building high-throughput APIs and accessible web applications.",
        entries: [],
        skillGroups: [],
      },
      {
        id: "sec_experience",
        kind: "experience",
        title: "Experience",
        entries: [
          {
            id: "ent_exp_1",
            title: "Senior Backend Engineer",
            subtitle: "Northstar Cloud",
            location: "Seattle, WA",
            startDate: "2022-04",
            endDate: "Present",
            tags: ["Python", "FastAPI", "PostgreSQL"],
            bullets: [
              {
                id: "bul_1",
                text: "Cut p95 PDF compilation latency by **42%** through SHA-256 content caching and async workers.",
              },
              {
                id: "bul_2",
                text: "Designed strict input validation and sandboxed workers handling *50k+ daily jobs*.",
              },
            ],
          },
        ],
        skillGroups: [],
      },
      {
        id: "sec_education",
        kind: "education",
        title: "Education",
        entries: [
          {
            id: "ent_edu_1",
            title: "B.S. in Computer Science",
            subtitle: "University of Washington",
            location: "Seattle, WA",
            startDate: "2015",
            endDate: "2019",
            grade: "3.85/4.0 GPA",
            tags: [],
            bullets: [],
          },
        ],
        skillGroups: [],
      },
      {
        id: "sec_skills",
        kind: "skills",
        title: "Technical Skills",
        entries: [],
        skillGroups: [
          {
            id: "skl_1",
            category: "Languages",
            items: ["Python", "TypeScript", "SQL", "LaTeX"],
          },
          {
            id: "skl_2",
            category: "Platforms",
            items: ["FastAPI", "React", "Docker", "Linux"],
          },
        ],
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function createSampleProfile(): MasterProfile {
  const starter = createStarterProfile();
  return {
    ...starter,
    sections: [
      ...starter.sections,
      {
        id: "sec_projects",
        kind: "projects",
        title: "Projects",
        entries: [
          {
            id: "ent_proj_1",
            title: "Accessible Resume Compiler",
            subtitle: "Open Source",
            startDate: "2024",
            endDate: "Present",
            url: "https://github.com/jordantaylor/resume-compiler",
            tags: ["Tectonic", "React", "WCAG 2.2"],
            bullets: [
              {
                id: "bul_p1",
                text: "Built [documentation](https://example.com/docs) and single-column TeX templates passing pdftotext order checks.",
              },
            ],
          },
        ],
        skillGroups: [],
      },
    ],
  };
}

function loadFromStorage(): StoredWorkspaceState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredWorkspaceState>;
    if (!parsed.profile || !parsed.theme) {
      return null;
    }
    return {
      profile: parsed.profile,
      variants: Array.isArray(parsed.variants) ? parsed.variants : [],
      activeVariantId: parsed.activeVariantId ?? null,
      theme: { ...DEFAULT_THEME, ...parsed.theme },
      lowBandwidthMode: Boolean(parsed.lowBandwidthMode),
      targetPages: parsed.targetPages ?? "1",
      colorScheme: parsed.colorScheme ?? "light",
    };
  } catch {
    return null;
  }
}

export function useResumeStore() {
  const [initial] = useState<StoredWorkspaceState>(() => {
    const saved = loadFromStorage();
    if (saved) {
      return saved;
    }
    return {
      profile: createStarterProfile(),
      variants: [],
      activeVariantId: null,
      theme: DEFAULT_THEME,
      lowBandwidthMode: false,
      targetPages: "1",
      colorScheme: "light",
    };
  });

  const [profile, setProfileState] = useState<MasterProfile>(initial.profile);
  const [variants, setVariants] = useState<ResumeVariant[]>(initial.variants);
  const [activeVariantId, setActiveVariantId] = useState<string | null>(
    initial.activeVariantId
  );
  const [theme, setTheme] = useState<ThemeConfig>(initial.theme);
  const [lowBandwidthMode, setLowBandwidthMode] = useState<boolean>(
    initial.lowBandwidthMode
  );
  const [targetPages, setTargetPages] = useState<TargetPagesMode>(
    initial.targetPages
  );
  const [colorScheme, setColorScheme] = useState<ColorSchemePreference>(
    initial.colorScheme
  );
  const [undoStack, setUndoStack] = useState<
    Array<{ profile: MasterProfile; variants: ResumeVariant[]; theme: ThemeConfig }>
  >([]);

  const activeVariant = useMemo(
    () => variants.find((v) => v.id === activeVariantId) ?? null,
    [variants, activeVariantId]
  );

  // Sync color scheme preference to root dataset
  useEffect(() => {
    const root = document.documentElement;
    if (colorScheme === "system") {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = colorScheme;
    }
  }, [colorScheme]);

  // Guest-first autosave to localStorage
  useEffect(() => {
    try {
      const payload: StoredWorkspaceState = {
        profile,
        variants,
        activeVariantId,
        theme,
        lowBandwidthMode,
        targetPages,
        colorScheme,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / private mode storage errors
    }
  }, [
    profile,
    variants,
    activeVariantId,
    theme,
    lowBandwidthMode,
    targetPages,
    colorScheme,
  ]);

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_UNDO_STACK - 1)),
      { profile, variants, theme },
    ]);
  }, [profile, variants, theme]);

  const undo = useCallback((): boolean => {
    if (undoStack.length === 0) {
      return false;
    }
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setProfileState(last.profile);
    setVariants(last.variants);
    setTheme(last.theme);
    return true;
  }, [undoStack]);

  const updateProfile = useCallback(
    (updater: (prev: MasterProfile) => MasterProfile) => {
      pushUndo();
      setProfileState((prev) => ({
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      }));
    },
    [pushUndo]
  );

  const replaceProfile = useCallback(
    (nextProfile: MasterProfile) => {
      pushUndo();
      setProfileState({
        ...nextProfile,
        updatedAt: new Date().toISOString(),
      });
    },
    [pushUndo]
  );

  const updateSection = useCallback(
    (sectionId: string, updater: (sec: ResumeSection) => ResumeSection) => {
      updateProfile((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => (s.id === sectionId ? updater(s) : s)),
      }));
    },
    [updateProfile]
  );

  const moveSection = useCallback(
    (index: number, direction: -1 | 1) => {
      updateProfile((prev) => {
        const nextIdx = index + direction;
        if (nextIdx < 0 || nextIdx >= prev.sections.length) {
          return prev;
        }
        const copy = [...prev.sections];
        const [moved] = copy.splice(index, 1);
        copy.splice(nextIdx, 0, moved);
        return { ...prev, sections: copy };
      });
    },
    [updateProfile]
  );

  const createVariant = useCallback(
    (name: string, targetRole?: string) => {
      pushUndo();
      const created: ResumeVariant = {
        id: createId("var"),
        name: name.trim() || "Tailored Variant",
        targetRole: targetRole?.trim() || null,
        hiddenSectionIds: [],
        hiddenEntryIds: [],
        hiddenBulletIds: [],
        sectionOrder: profile.sections.map((s) => s.id),
        sectionTitles: {},
        updatedAt: new Date().toISOString(),
      };
      setVariants((prev) => [...prev, created]);
      setActiveVariantId(created.id);
    },
    [profile.sections, pushUndo]
  );

  const updateActiveVariant = useCallback(
    (updater: (v: ResumeVariant) => ResumeVariant) => {
      if (!activeVariantId) {
        return;
      }
      pushUndo();
      setVariants((prev) =>
        prev.map((v) =>
          v.id === activeVariantId
            ? { ...updater(v), updatedAt: new Date().toISOString() }
            : v
        )
      );
    },
    [activeVariantId, pushUndo]
  );

  const deleteVariant = useCallback(
    (variantId: string) => {
      pushUndo();
      setVariants((prev) => prev.filter((v) => v.id !== variantId));
      setActiveVariantId((cur) => (cur === variantId ? null : cur));
    },
    [pushUndo]
  );

  const loadSampleResume = useCallback(() => {
    pushUndo();
    setProfileState(createSampleProfile());
    setVariants([]);
    setActiveVariantId(null);
    setTheme(DEFAULT_THEME);
  }, [pushUndo]);

  const hydrateFromServer = useCallback(
    (data: {
      profile: MasterProfile;
      variants: ResumeVariant[];
      activeVariantId: string | null;
      theme: ThemeConfig;
    }) => {
      setProfileState(data.profile);
      setVariants(data.variants);
      setActiveVariantId(data.activeVariantId);
      setTheme({ ...DEFAULT_THEME, ...data.theme });
    },
    []
  );

  const restoreBackup = useCallback(
    (data: {
      profile: MasterProfile;
      variants?: ResumeVariant[];
      theme?: ThemeConfig;
    }) => {
      pushUndo();
      setProfileState({
        ...data.profile,
        updatedAt: new Date().toISOString(),
      });
      if (Array.isArray(data.variants)) {
        setVariants(data.variants);
        setActiveVariantId((cur) =>
          cur && data.variants?.some((v) => v.id === cur) ? cur : null
        );
      }
      if (data.theme && typeof data.theme === "object") {
        setTheme({ ...DEFAULT_THEME, ...data.theme });
      }
    },
    [pushUndo]
  );

  const clearLocalData = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    setUndoStack([]);
    setProfileState(createStarterProfile());
    setVariants([]);
    setActiveVariantId(null);
    setTheme(DEFAULT_THEME);
  }, []);

  return {
    profile,
    variants,
    activeVariantId,
    activeVariant,
    theme,
    lowBandwidthMode,
    targetPages,
    colorScheme,
    canUndo: undoStack.length > 0,
    setActiveVariantId,
    setTheme,
    setLowBandwidthMode,
    setTargetPages,
    setColorScheme,
    updateProfile,
    replaceProfile,
    updateSection,
    moveSection,
    createVariant,
    updateActiveVariant,
    deleteVariant,
    undo,
    loadSampleResume,
    hydrateFromServer,
    restoreBackup,
    clearLocalData,
  };
}
