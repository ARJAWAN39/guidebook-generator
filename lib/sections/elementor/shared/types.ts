/**
 * Shared types for Elementor usage subsections.
 * Behavior identical to the original section-3-elementor-usage.ts types.
 */

export enum ElementorPanel {
  TopBar = "Top Bar",
  WidgetPanel = "Widget / Elements Panel",
  InspectorTabs = "Content & Style Tabs",
  PageSettings = "Page Settings",
  Navigator = "Structure Navigator",
  History = "History & Revisions",
  Responsive = "Responsive Preview",
  Publishing = "Preview & Publish",
  Canvas = "Visual Canvas",
  EditorMenu = "Main Menu",
  SiteSettings = "Site Settings",
  ContainerSettings = "Container Settings",
  ContextMenu = "Right-Click Context Menu",
  Templates = "Templates Library",
  Shortcuts = "Keyboard Shortcuts",
}

/** Where an option's data came from. Never guess silently. */
export type OptionSource = "image-1" | "assumed-awaiting-screenshot";

export interface EditableOption {
  /** Stable id, e.g. "widget-search". Never rename once captured. */
  id: string;
  /** Short label shown in guide tables and badges. */
  label: string;
  /** Logical group for rendering and progress. */
  panel: ElementorPanel;
  /** Playwright selectors, first match wins. */
  selectors: string[];
  /** What the control is. */
  whatItIs: string;
  /** When a non-technical user needs it. */
  whenToUse: string;
  /** Exact click path. */
  howTo: string[];
  /** Steps to reach the control before using it (e.g. "Select a widget"). */
  precondition?: string;
  /** True when the control needs Elementor Pro. */
  requiresPro?: boolean;
  /** Version caveat, e.g. "Elementor 3.26+ top-bar UI". */
  versionNote?: string;
  /** Provenance — assumed options are refined once their screenshot lands. */
  source: OptionSource;
}

export type AvailabilityStatus = "present" | "not-available";

export interface UsageStepResult {
  optionId: string;
  label: string;
  /** True only when the control was found and visible. */
  found: boolean;
  /** "present" or "not available" — absent controls never fail. */
  status: AvailabilityStatus;
  /** Viewport box when found; null when absent. */
  box: { x: number; y: number; width: number; height: number } | null;
  /** Human note, e.g. why a control is not available. */
  note?: string;
}

/** Minimal page surface — structural typing keeps Playwright optional. */
export interface UsagePage {
  locator(selector: string): {
    first(): {
      isVisible(): Promise<boolean>;
      boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
    };
  };
}

/** One subsection's contract. See lib/sections/elementor/NN-*.ts. */
export interface ElementorSubsection {
  /** Stable id, e.g. "01-editor-overview". */
  id: string;
  /** Display label, e.g. "01 - Editor Overview". */
  label: string;
  /** What this part of Elementor does and when the user needs it. */
  description: string;
  /** Source-of-truth image for this subsection. */
  screenshot: string;
  /** True when the screenshot file has been read and labels verified. */
  screenshotVerified: boolean;
  /** This subsection's options. */
  options: EditableOption[];
}
