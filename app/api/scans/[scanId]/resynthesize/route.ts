import { NextResponse } from "next/server";
import { getScanSnapshot, recordAuditEvent, updateScan } from "@/lib/scans/db";
import { refreshGuidebookImageUrls, screenshotApiUrl } from "@/lib/scans/guidebook-urls";
import {
  GuidebookIntegrityError,
  synthesizeGuidebook,
  synthesizeWithBlueprint,
  type ExecutedStep,
  type GuidebookOutput,
} from "@/lib/ai/synthesizer";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "@/lib/ai/archetypes";
import { detectCapabilities } from "@/lib/sections/capabilities";
import type { AutomationPlan, SiteDiscoveryContext } from "@/lib/ai/planner";
import { ensureFrontendSteps } from "@/lib/ai/planner";
import { matchPlanStep } from "@/lib/scans/plan-match";
import { getRequestUser, ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorize(request: Request, scanId: string) {
  if (!(await ownsScan(request, scanId))) throw new Error("unauthorized");
}

export async function POST(request: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  try {
    await authorize(request, scanId);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const snapshot = await getScanSnapshot(scanId);
    if (!snapshot) {
      return NextResponse.json({ error: "Scan not found" }, { status: 404 });
    }

    // Relative same-origin figure URLs. request.url reports the internal
    // localhost origin behind the staging proxy, which would break the browser.
    const screensWithUrls = await Promise.all(
      snapshot.screens.map(async (screen) => {
        const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
        const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
        return {
          ...screen,
          screenshotUrl: screenshotKey ? screenshotApiUrl(scanId, screenshotKey) : undefined,
          fullPageScreenshotUrl: fullPageKey ? screenshotApiUrl(scanId, fullPageKey) : undefined,
        };
      }),
    );

    const siteContext: SiteDiscoveryContext = {
      siteUrl: snapshot.siteUrl,
      adminUrl: `${snapshot.siteUrl.replace(/\/+$/, "")}/wp-admin/`,
      siteTitle: snapshot.title || "Website",
      adminMenus: [],
      detectedComponents: snapshot.detectedComponents || [],
      postTypes: [],
    };

    const storedPlan: AutomationPlan = snapshot.plan || {
      prompt: snapshot.prompt || "",
      guideTitle: `${snapshot.title || "Website"} - User Guide`,
      summary: `${snapshot.understanding?.workflowSummary || "Complete website user guide."}`,
      targetAudience: "Website Administrator & Content Manager",
      sections: [],
    };
    // Upgrade plans stored by older code that lack the frontend entry steps,
    // so re-synthesis and the displayed AI Action Plan stay structurally
    // correct. (Figures still require a fresh scan when evidence is missing.)
    const ensuredSections = ensureFrontendSteps(storedPlan.sections, siteContext);
    const planStepIds = ensuredSections.flatMap((section) => section.steps).map((step) => step.id);
    const inferredCapabilities = storedPlan.capabilities ?? (() => {
      const detected = new Set(detectCapabilities(siteContext));
      if (planStepIds.some((id) => id.startsWith("opt-ecom-"))) detected.add("ecommerce");
      return Array.from(detected);
    })();
    const plan: AutomationPlan = {
      ...storedPlan,
      capabilities: inferredCapabilities,
      ...(storedPlan.guideProfile || snapshot.limits?.guideProfile
        ? {
            guideProfile: storedPlan.guideProfile ?? snapshot.limits?.guideProfile,
            guideAddons: storedPlan.guideAddons ?? snapshot.limits?.guideAddons,
          }
        : {}),
      sections: ensuredSections,
    };

    const planSteps = plan.sections.flatMap((section) => section.steps);

    // Reconstruct ExecutedSteps
    const executedSteps: ExecutedStep[] = screensWithUrls.map((screen, index) => {
      const matchedPlanStep = matchPlanStep(planSteps, screen) || {
        id: screen.id,
        stepNumber: index + 1,
        sectionTitle: screen.title,
        title: screen.title,
        instruction: screen.title,
        urlPath: screen.url,
        action: "screenshot" as const,
        highlightSelectors: [],
        figureCaption: screen.title,
      };

      return {
        step: matchedPlanStep,
        screenshotUrl: screen.screenshotUrl,
        fullPageScreenshotUrl: screen.fullPageScreenshotUrl,
        success: true,
        pageTitle: screen.title,
        currentUrl: screen.url,
        evidenceQuality: "usable" as const,
        evidence: {
          buttons: (screen.metadata.buttons as string[]) || [],
          headings: (screen.metadata.headings as string[]) || [],
          tableRows: (screen.metadata.tableRows as string[]) || [],
          tabs: (screen.metadata.tabs as string[]) || [],
          screenType: screen.screenType,
          adapter: screen.adapter,
          customPostType: typeof screen.metadata.customPostType === "string" ? screen.metadata.customPostType : undefined,
          productType: typeof screen.metadata.productType === "string" ? screen.metadata.productType : undefined,
          visibleTextHints: (screen.metadata.fieldLabels as string[]) || [],
          aiControls: (screen.metadata.aiControls as Array<{
            label: string;
            whatItIs: string;
            whenToUse: string;
            howToUse: string[];
            proTip?: string;
          }>) || [],
          annotatedLabels: ((screen.metadata.annotatedLabels as string[]) || (screen.metadata.labels as string[]) || []),
        },
      };
    });

    let newGuidebook: GuidebookOutput;
    let incompleteReason: string | null = null;
    try {
      newGuidebook = await synthesizeGuidebook(plan, executedSteps, siteContext, snapshot.understanding);
    } catch (e) {
      if (e instanceof GuidebookIntegrityError && e.guidebook) {
        // The book is missing figures. Keep it, say why, and let the operator
        // recapture the missing screens and regenerate.
        newGuidebook = e.guidebook;
        incompleteReason = e.message;
      } else {
        console.warn("synthesizeGuidebook error in resynthesize, falling back to blueprint:", e);
        const archetypeKey = detectWebsiteArchetype(siteContext.detectedComponents, siteContext.postTypes, siteContext.adminMenus);
        newGuidebook = synthesizeWithBlueprint(plan, executedSteps, siteContext, ARCHETYPE_BLUEPRINTS[archetypeKey], snapshot.understanding);
      }
    }

    // Update database record (including the upgraded plan so the AI Action
    // Plan tab stays structurally correct on subsequent views)
    await updateScan(scanId, {
      generatedGuidebook: newGuidebook,
      automationPlan: plan,
    });

    const updatedSnapshot = await getScanSnapshot(scanId);
    if (updatedSnapshot) {
      updatedSnapshot.screens = screensWithUrls;
      // Figure routes authenticate with the dashboard session cookie. Keep
      // stored content token-free so signing out revokes browser access.
      if (updatedSnapshot.guidebook?.markdown) {
        const keyToUrl = new Map<string, string>();
        for (const screen of screensWithUrls) {
          const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
          const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
          if (screenshotKey) keyToUrl.set(screenshotKey, screenshotApiUrl(scanId, screenshotKey));
          if (fullPageKey) keyToUrl.set(fullPageKey, screenshotApiUrl(scanId, fullPageKey));
        }
        updatedSnapshot.guidebook = {
          ...updatedSnapshot.guidebook,
          markdown: refreshGuidebookImageUrls(updatedSnapshot.guidebook.markdown, keyToUrl),
        };
      }
    }

    const actor = await getRequestUser(request);
    if (actor) await recordAuditEvent({ actor, action: "scan.resynthesized", targetType: "scan", targetId: scanId, metadata: { incomplete: Boolean(incompleteReason) } });
    return NextResponse.json(
      {
        success: true,
        incomplete: Boolean(incompleteReason),
        incompleteReason,
        guidebook: newGuidebook,
        snapshot: updatedSnapshot,
      },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (error) {
    console.error("Resynthesize failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to resynthesize guidebook" },
      { status: 500 },
    );
  }
}
