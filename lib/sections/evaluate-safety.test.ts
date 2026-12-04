import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildEl6Steps, renderSectionsManage } from "./section-3-elementor-6";
import type { ExecutedStep } from "../ai/synthesizer";

/**
 * Extracts each `.evaluate((...) => { ... })` body by balanced braces and checks
 * for nested named functions (`const helper = (...) =>` or `function helper(`),
 * which tsx/esbuild wraps in `__name(...)` and throws `ReferenceError: __name is not defined`
 * inside the browser page context.
 */
function findNestedFunctionsInEvaluate(source: string): Array<{ line: number; snippet: string }> {
  const violations: Array<{ line: number; snippet: string }> = [];
  const evalPattern = /\.(?:evaluate|waitForFunction)\(\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = evalPattern.exec(source)) !== null) {
    const startBrace = match.index + match[0].length - 1;
    let depth = 0;
    let endBrace = -1;
    for (let i = startBrace; i < source.length; i++) {
      const ch = source[i];
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          endBrace = i;
          break;
        }
      }
    }
    if (endBrace === -1) continue;
    const body = source.slice(startBrace + 1, endBrace);
    const nestedRegex = /(?:^|\n)\s*(?:const|let|var)\s+[a-zA-Z_$][\w$]*\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>|(?:^|\n)\s*(?:async\s+)?function\s+[a-zA-Z_$][\w$]*\s*\(/g;
    let nested: RegExpExecArray | null;
    while ((nested = nestedRegex.exec(body)) !== null) {
      const offset = startBrace + 1 + nested.index;
      const line = source.slice(0, offset).split("\n").length;
      violations.push({ line, snippet: nested[0].trim() });
    }
  }
  return violations;
}

describe("Browser evaluate() safety & Elementor profile guards", () => {
  it("all section modules, scan runner, and vision-annotator contain no nested named functions in evaluate()", () => {
    const collectTsFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true })) {
        const rel = path.posix.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...collectTsFiles(rel));
        else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) out.push(rel);
      }
      return out;
    };
    const activeFiles = [
      ...collectTsFiles("lib/sections"),
      ...collectTsFiles("lib/scans"),
      "lib/ai/vision-annotator.ts",
    ];
    const allViolations: string[] = [];
    for (const rel of activeFiles) {
      const full = path.join(process.cwd(), rel);
      const src = fs.readFileSync(full, "utf-8");
      for (const v of findNestedFunctionsInEvaluate(src)) {
        allViolations.push(`${rel}:${v.line} -> ${v.snippet}`);
      }
    }
    expect(allViolations).toEqual([]);
  });

  it("el6 omits Pick Flexbox cleanly on Classic Sections sites and keeps all 7 steps on Flexbox Container sites", () => {
    const classic = buildEl6Steps(26, { layoutEngine: "sections" });
    expect(classic.steps.map((s) => s.id)).toEqual([
      "el6-add-container",
      "el6-open-widget-area",
      "el6-pick-structure",
      "el6-open-widget-picker",
      "el6-show-widgets",
      "el6-remove-section",
    ]);

    const containers = buildEl6Steps(26, { layoutEngine: "containers" });
    expect(containers.steps.map((s) => s.id)).toContain("el6-pick-flexbox");
    expect(containers.steps.map((s) => s.id)).toContain("el6-remove-section");
    expect(containers.steps).toHaveLength(7);

    // Even when pick-flexbox is absent from executed steps (or marked notApplicable),
    // renderSectionsManage numbers 11.1–11.6 cleanly with zero missing-screenshot banners.
    const executed: ExecutedStep[] = classic.steps.map((step) => ({
      step,
      success: true,
      screenshotUrl: `/screens/${step.id}.png`,
    }));
    const md = renderSectionsManage({
      domain: "tmsplus.six.my",
      steps: executed,
      renderScreenshot: (s, title, fig) => (s?.screenshotUrl ? `![${fig} ${title}](${s.screenshotUrl})\n\n` : ""),
      missingNote: "MISSING_SHOT\n\n",
    });
    expect(md).not.toContain("MISSING_SHOT");
    expect(md).not.toContain("pick-flexbox");
    expect(md).toContain("### 11.3 Structure Tile");
    expect(md).toContain("### 11.5 Widget Tiles");
    expect(md).toContain("### 11.6 Delete Section");
  });
});
