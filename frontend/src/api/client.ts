import type {
  AiPatchRequest,
  AtsCheckRequest,
  AtsCheckResponse,
  CompileRequest,
  JsonPatchOperation,
  JsonValue,
  MasterProfile,
  ResumeVariant,
  Snapshot,
  ThemeConfig,
} from "../types/resume";

const API_ROOT = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "")
  .trim()
  .replace(/\/+$/, "");
const API_BASE = `${API_ROOT}/api/v1`;

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  return `${API_ROOT}${path}`;
}

export interface FontOption {
  id: string;
  label: string;
  category: "sans" | "serif";
}

export interface ColorOption {
  hex: string;
  label: string;
  contrastOnWhite: number;
}

export interface TemplateOption {
  id: string;
  label: string;
}

export interface MetaOptionsResponse {
  templates: TemplateOption[];
  legacyTemplateAliases: string[];
  fonts: FontOption[];
  textColors: ColorOption[];
  headingColors: ColorOption[];
  bounds: {
    fontSizePt: [number, number];
    lineHeight: [number, number];
    marginsIn: [number, number];
    sectionGapPt: [number, number];
  };
  aiEnabled: boolean;
  maxUploadBytes: number;
}

export interface WorkspacePayload {
  profile: MasterProfile;
  variants: ResumeVariant[];
  activeVariantId: string | null;
  theme: ThemeConfig;
}

export interface WorkspaceResponse extends WorkspacePayload {
  exists: boolean;
  snapshots: Snapshot[];
}

export interface DeleteWorkspaceResponse {
  deletedWorkspaces: number;
  deletedSnapshots: number;
  deletedPdfCacheRows: number;
  deletedPdfFiles: number;
}

export interface CompileApiResponse {
  sha256: string;
  pageCount: number;
  pdfUrl: string;
  cached: boolean;
  cacheHit: boolean;
  compileTimeMs: number;
  warnings: string[];
  texSource?: string | null;
  page2SpillSnippet?: string | null;
  adjustedTheme?: ThemeConfig | null;
  overflowing: boolean;
  underfill: boolean;
  page2LineCount?: number | null;
  iterations: number;
}

export interface ImportResponse {
  profile: MasterProfile;
  warnings: string[];
  detectedFormat: string;
}

export interface PatchDiffItem {
  op: string;
  path: string;
  before: JsonValue;
  after: JsonValue;
  description: string;
}

export interface AiPatchApiResponse {
  provider: string;
  model: string;
  summary: string;
  patches: JsonPatchOperation[];
  diffs: PatchDiffItem[];
  patchedProfile: MasterProfile;
  patchedVariant?: ResumeVariant | null;
  warnings: string[];
}

export interface ApplyPatchResponse {
  profile: MasterProfile;
  variant?: ResumeVariant | null;
  diffs: PatchDiffItem[];
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseErrorDetail(resp: Response): Promise<string> {
  try {
    const data = (await resp.json()) as { detail?: unknown };
    if (typeof data.detail === "string") {
      return data.detail;
    }
    if (Array.isArray(data.detail)) {
      return JSON.stringify(data.detail);
    }
  } catch {
    // Fallback to plain text
  }
  return resp.statusText || `HTTP ${resp.status}`;
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!resp.ok) {
    throw new ApiError(resp.status, await parseErrorDetail(resp));
  }
  return (await resp.json()) as T;
}

export const apiClient = {
  fetchMetaOptions(signal?: AbortSignal): Promise<MetaOptionsResponse> {
    return requestJson<MetaOptionsResponse>("/meta/options", { signal });
  },

  getWorkspace(signal?: AbortSignal): Promise<WorkspaceResponse> {
    return requestJson<WorkspaceResponse>("/workspace", { signal });
  },

  saveWorkspace(
    payload: WorkspacePayload,
    signal?: AbortSignal
  ): Promise<WorkspaceResponse> {
    return requestJson<WorkspaceResponse>("/workspace", {
      method: "PUT",
      body: JSON.stringify(payload),
      signal,
    });
  },

  deleteWorkspace(): Promise<DeleteWorkspaceResponse> {
    return requestJson<DeleteWorkspaceResponse>("/workspace", {
      method: "DELETE",
    });
  },

  compileResume(
    payload: CompileRequest,
    options: { autofit?: boolean; targetPages?: "1" | "2" } = {},
    signal?: AbortSignal
  ): Promise<CompileApiResponse> {
    const params = new URLSearchParams();
    if (options.autofit) {
      params.set("autofit", "true");
    }
    if (options.targetPages) {
      params.set("target_pages", options.targetPages);
    }
    const qs = params.toString();
    return requestJson<CompileApiResponse>(
      `/compile${qs ? `?${qs}` : ""}`,
      {
        method: "POST",
        body: JSON.stringify(payload),
        signal,
      }
    );
  },

  async exportTex(payload: CompileRequest): Promise<{ blob: Blob; filename: string }> {
    const resp = await fetch(`${API_BASE}/export/tex`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      throw new ApiError(resp.status, await parseErrorDetail(resp));
    }
    const disp = resp.headers.get("Content-Disposition") ?? "";
    const match = /filename="([^"]+)"/.exec(disp);
    return {
      blob: await resp.blob(),
      filename: match ? match[1] : "resume.tex",
    };
  },

  runAtsCheck(
    payload: AtsCheckRequest,
    signal?: AbortSignal
  ): Promise<AtsCheckResponse> {
    return requestJson<AtsCheckResponse>("/ats-check", {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    });
  },

  async importResumeFile(file: File): Promise<ImportResponse> {
    const form = new FormData();
    form.append("file", file);
    const resp = await fetch(`${API_BASE}/import`, {
      method: "POST",
      credentials: "include",
      body: form,
    });
    if (!resp.ok) {
      throw new ApiError(resp.status, await parseErrorDetail(resp));
    }
    return (await resp.json()) as ImportResponse;
  },

  requestAiPatch(
    payload: AiPatchRequest,
    signal?: AbortSignal
  ): Promise<AiPatchApiResponse> {
    return requestJson<AiPatchApiResponse>("/ai/patch", {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    });
  },

  applyAiPatch(payload: {
    profile: MasterProfile;
    variant?: ResumeVariant | null;
    patches: JsonPatchOperation[];
  }): Promise<ApplyPatchResponse> {
    return requestJson<ApplyPatchResponse>("/ai/apply-patch", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  createSnapshot(payload: {
    label: string;
    profile: MasterProfile;
    variant?: ResumeVariant | null;
    theme: ThemeConfig;
  }): Promise<Snapshot> {
    return requestJson<Snapshot>("/snapshots", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  restoreSnapshot(snapshotId: string): Promise<WorkspaceResponse> {
    return requestJson<WorkspaceResponse>(
      `/snapshots/${encodeURIComponent(snapshotId)}/restore`,
      { method: "POST" }
    );
  },
};
