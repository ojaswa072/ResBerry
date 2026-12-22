export type SectionKind =
  | "summary"
  | "experience"
  | "education"
  | "projects"
  | "skills"
  | "certifications"
  | "awards"
  | "volunteer"
  | "publications"
  | "custom";

export type TemplateId = "classic" | "modern_minimal" | "executive";
export type PaperSize = "letter" | "a4";

export type AtsSeverity = "pass" | "info" | "warning" | "critical";
export type AtsCategory = "parsing" | "structure" | "content" | "formatting";
export type AtsGrade = "excellent" | "good" | "needs_work" | "poor";

export type AiTaskType =
  | "tailor_to_jd"
  | "improve_bullets"
  | "fix_ats_issues"
  | "condense_to_one_page";

export type JsonPatchOp = "add" | "remove" | "replace" | "move" | "copy" | "test";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface ContactLink {
  id: string;
  label: string;
  url: string;
}

export interface BulletItem {
  id: string;
  text: string;
}

export interface SkillGroup {
  id: string;
  category: string;
  items: string[];
}

export interface SectionEntry {
  id: string;
  title: string;
  subtitle?: string | null;
  location?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  grade?: string | null;
  url?: string | null;
  tags: string[];
  bullets: BulletItem[];
}

export interface ResumeSection {
  id: string;
  kind: SectionKind;
  title: string;
  summaryText?: string | null;
  entries: SectionEntry[];
  skillGroups: SkillGroup[];
}

export interface MasterProfile {
  id: string;
  schemaVersion: 1;
  fullName: string;
  headline?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  links: ContactLink[];
  sections: ResumeSection[];
  updatedAt: string;
}

export interface ThemeConfig {
  templateId: TemplateId;
  fontId: string;
  fontSizePt: number;
  lineHeight: number;
  marginTopIn: number;
  marginBottomIn: number;
  marginLeftIn: number;
  marginRightIn: number;
  sectionGapPt: number;
  textColor: string;
  headingColor: string;
  paperSize: PaperSize;
  showLinksUnderline: boolean;
}

export interface ResumeVariant {
  id: string;
  name: string;
  targetRole?: string | null;
  hiddenSectionIds: string[];
  hiddenEntryIds: string[];
  hiddenBulletIds: string[];
  sectionOrder: string[];
  sectionTitles: Record<string, string>;
  theme?: ThemeConfig | null;
  updatedAt: string;
}

export interface Snapshot {
  id: string;
  label: string;
  profileId: string;
  variantId?: string | null;
  profile: MasterProfile;
  variant?: ResumeVariant | null;
  theme: ThemeConfig;
  createdAt: string;
}

export interface CompileRequest {
  profile: MasterProfile;
  variant?: ResumeVariant | null;
  theme: ThemeConfig;
  includeTex?: boolean;
}

export interface CompileResponse {
  sha256: string;
  pageCount: number;
  pdfUrl: string;
  cached: boolean;
  compileTimeMs: number;
  warnings: string[];
  texSource?: string | null;
}

export interface AtsCheckItem {
  id: string;
  category: AtsCategory;
  severity: AtsSeverity;
  title: string;
  detail: string;
  sectionId?: string | null;
  entryId?: string | null;
}

export interface AtsCheckRequest {
  profile: MasterProfile;
  variant?: ResumeVariant | null;
  theme: ThemeConfig;
  jobDescription?: string | null;
}

export interface AtsCheckResponse {
  score: number;
  grade: AtsGrade;
  pageCount: number;
  wordCount: number;
  extractionSuccess: boolean;
  extractedTextPreview: string;
  checks: AtsCheckItem[];
  keywordsMatched: string[];
  keywordsMissing: string[];
}

export interface JsonPatchOperation {
  op: JsonPatchOp;
  path: string;
  value?: JsonValue;
  from?: string | null;
}

export interface AiPatchRequest {
  consentGranted: boolean;
  task: AiTaskType;
  profile: MasterProfile;
  variant?: ResumeVariant | null;
  jobDescription?: string | null;
  targetSectionId?: string | null;
  userInstructions?: string | null;
}

export interface AiPatchResponse {
  provider: string;
  model: string;
  summary: string;
  patches: JsonPatchOperation[];
  warnings: string[];
}
