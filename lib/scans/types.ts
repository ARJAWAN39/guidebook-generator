import { z } from "zod";
import type { AutomationPlan } from "../ai/planner";
import type { GuidebookOutput } from "../ai/synthesizer";
import type { SiteSystemUnderstanding } from "../ai/system-understanding";

export const GUIDE_PROFILES = ["informative", "ecommerce", "full"] as const;
export type GuideProfile = (typeof GUIDE_PROFILES)[number];

export const GUIDE_ADDONS = ["blog", "menus", "users", "elementor_advanced"] as const;
export type GuideAddon = (typeof GUIDE_ADDONS)[number];

export interface GuideSelection {
  profile: GuideProfile;
  addons?: GuideAddon[];
}

export interface ScanLimits {
  maxUrls: number;
  maxDurationMinutes: number;
  maxArtifactBytes: number;
  guideProfile?: GuideProfile;
  guideAddons?: GuideAddon[];
  hiddenChapters?: string[];
}

export const DEFAULT_SCAN_LIMITS: ScanLimits = {
  maxUrls: 2_000,
  maxDurationMinutes: 90,
  maxArtifactBytes: 5 * 1024 * 1024 * 1024,
};

export const createScanSchema = z.object({
  presetId: z.string().trim().min(1).max(64).optional(),
  siteUrl: z.string().trim().url().max(2_048).optional(),
  username: z.string().trim().min(1).max(320).optional(),
  password: z.string().min(1).max(1_024).optional(),
  apiKey: z.string().trim().min(1).max(128).optional(),
  prompt: z.string().trim().max(5_000).optional(),
  fastTestMode: z.boolean().optional(),
  guideProfile: z.enum(GUIDE_PROFILES).optional(),
  guideAddons: z.array(z.enum(GUIDE_ADDONS)).max(GUIDE_ADDONS.length).optional(),
  limits: z
    .object({
      maxUrls: z.number().int().min(10).max(10_000).optional(),
      maxDurationMinutes: z.number().int().min(5).max(360).optional(),
      maxArtifactBytes: z.number().int().min(50_000_000).max(20_000_000_000).optional(),
    })
    .optional(),
});

export type CreateScanInput = z.infer<typeof createScanSchema>;
export type ScanStatus =
  | "queued"
  | "running"
  | "completed"
  | "partial"
  | "blocked"
  | "failed"
  | "cancelled";

export type ScanStage =
  | "validating"
  | "queued"
  | "authenticating"
  | "discovering"
  | "planning"
  | "ai_exploring"
  | "inventorying"
  | "crawling"
  | "validating_links"
  | "capturing_evidence"
  | "visual_review"
  | "synthesizing"
  | "quality_review"
  | "rendering_pdf"
  | "finalizing"
  | "complete";

export interface ScanProgress {
  discoveredUrls: number;
  processedUrls: number;
  screensCaptured: number;
  linksChecked: number;
  linksFailed: number;
  inventoryRecords: number;
  skippedActions: number;
  artifactBytes: number;
  /** Section ids fully executed, in registry order. Powers the UI bar + retry. */
  completedSections?: string[];
  /** Section id of the step currently executing. */
  currentSection?: string;
  /** First section with zero usable screenshots (set at finalizing). */
  failedSection?: string;
}

export const EMPTY_PROGRESS: ScanProgress = {
  discoveredUrls: 0,
  processedUrls: 0,
  screensCaptured: 0,
  linksChecked: 0,
  linksFailed: 0,
  inventoryRecords: 0,
  skippedActions: 0,
  artifactBytes: 0,
};

export type ActionClassification =
  | "safe_navigation"
  | "safe_editor_open"
  | "external_navigation"
  | "non_http"
  | "blocked_mutation"
  | "blocked_auth"
  | "invalid";

export interface TargetElement {
  id: string;
  role: string;
  label: string;
  locator: string;
  href?: string;
  classification: ActionClassification;
  skipReason?: string;
  box: { x: number; y: number; width: number; height: number };
}

export interface DiscoveredScreen {
  id: string;
  url: string;
  title: string;
  screenType: string;
  adapter: string;
  representative: boolean;
  screenshotUrl?: string;
  fullPageScreenshotUrl?: string;
  targetCount: number;
  metadata: Record<string, unknown>;
}

export interface LinkCheck {
  id: string;
  sourceUrl: string;
  targetUrl: string;
  scope: "admin" | "public" | "external" | "protocol";
  classification: ActionClassification;
  statusCode?: number;
  ok?: boolean;
  skipReason?: string;
  error?: string;
}

export interface CoverageReport {
  adapters: string[];
  unsupportedAreas: string[];
  partialReasons: string[];
  expectedWorkflows: number;
  capturedWorkflows: number;
}

export interface ScanFindingEntry {
  id: string;
  severity: "info" | "warning" | "error";
  kind: string;
  url?: string;
  message: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ScanSnapshot {
  id: string;
  siteUrl: string;
  title?: string;
  prompt?: string;
  status: ScanStatus;
  stage: ScanStage;
  progress: ScanProgress;
  limits: ScanLimits;
  detectedComponents: string[];
  coverage: CoverageReport;
  error?: { code: string; message: string };
  cancelRequested: boolean;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  expiresAt: string;
  plan?: AutomationPlan;
  understanding?: SiteSystemUnderstanding;
  guidebook?: GuidebookOutput;
  screens: DiscoveredScreen[];
  linkSummary: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  recentLinks: LinkCheck[];
  recentFindings?: ScanFindingEntry[];
}

export interface ScanCredentials {
  username?: string;
  password?: string;
  apiKey?: string;
}
