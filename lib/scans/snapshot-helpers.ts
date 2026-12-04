import type { DashboardRole } from "./db";
import type { ScanStatus } from "./types";

export const TERMINAL_SCAN_STATUSES = new Set<ScanStatus>([
  "completed",
  "partial",
  "blocked",
  "failed",
  "cancelled",
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTerminalScanStatus(status: string): boolean {
  return TERMINAL_SCAN_STATUSES.has(status as ScanStatus);
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

/** Ensures auth redirect targets always remain relative same-origin paths. */
export function safeNextPath(next: string | undefined | null, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}

export function defaultHomePath(role?: DashboardRole | null): string {
  if (role === "admin" || role === "developer" || role === "web_designer") return "/dashboard";
  return "/scan";
}

export interface ParsedMissingItem {
  section?: string;
  stepNumber?: string;
  title: string;
  stepId?: string;
  reason?: string;
}

export interface ParsedScanError {
  headline: string;
  code: string;
  items: ParsedMissingItem[];
  moreCount: number;
}

export function parseScanErrorMessage(code: string, message: string): ParsedScanError {
  if (!message) return { headline: "An error occurred", code, items: [], moreCount: 0 };

  const missingIdx = message.indexOf("Missing:");
  if (missingIdx !== -1) {
    const headline = message.slice(0, missingIdx).trim().replace(/\.$/, "");
    let missingPart = message.slice(missingIdx + "Missing:".length).trim().replace(/\.$/, "");

    let moreCount = 0;
    const moreMatch = missingPart.match(/;?\s*(?:and\s+)?(\d+)\s+more$/i);
    if (moreMatch && moreMatch.index !== undefined) {
      moreCount = parseInt(moreMatch[1], 10);
      missingPart = missingPart.slice(0, moreMatch.index).trim().replace(/;$/, "");
    }

    const rawItems = missingPart.split(/;\s*(?=\d+\.|\w+#\d+)/).map((s) => s.trim()).filter(Boolean);
    const items: ParsedMissingItem[] = [];

    for (const raw of rawItems) {
      const dashIdx = raw.indexOf(" — ");
      let header = raw;
      let reason = "";
      if (dashIdx !== -1) {
        header = raw.slice(0, dashIdx).trim();
        reason = raw.slice(dashIdx + 3).trim();
      }

      const stepMatch = header.match(/#(\d+)/);
      const stepNumber = stepMatch ? stepMatch[1] : undefined;

      const idMatch = header.match(/\(([^)]+)\)$/);
      const stepId = idMatch ? idMatch[1] : undefined;

      let section = "";
      let title = header;
      if (stepMatch && stepMatch.index !== undefined) {
        section = header.slice(0, stepMatch.index).trim();
        let afterStep = header.slice(stepMatch.index + stepMatch[0].length).trim();
        if (idMatch) {
          afterStep = afterStep.replace(/\s*\([^)]+\)$/, "").trim();
        }
        title = afterStep || header;
      }

      items.push({ section, stepNumber, title, stepId, reason });
    }

    return { headline, code, items, moreCount };
  }

  return { headline: message, code, items: [], moreCount: 0 };
}
