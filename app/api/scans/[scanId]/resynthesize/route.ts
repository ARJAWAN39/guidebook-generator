import { NextResponse } from "next/server";
import { assertScanAccess, getScanSnapshot, updateScan } from "@/lib/scans/db";
import { signedArtifactUrl } from "@/lib/scans/object-store";
import { synthesizeGuidebook, synthesizeWithBlueprint, matchScreenToPlanStep, type ExecutedStep, type GuidebookOutput } from "@/lib/ai/synthesizer";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "@/lib/ai/archetypes";
import type { AutomationPlan, SiteDiscoveryContext } from "@/lib/ai/planner";
import { ensureFrontendSteps } from "@/lib/ai/planner";
import { normalizeScanTargetUrl } from "@/lib/scans/security";
import { ownsScan } from "@/lib/scans/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bearerToken(request: Request): string {
  const authorization = request.headers.get("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

async function authorize(request: Request, scanId: string) {
  try {
    const token = bearerToken(request);
    if (!token) throw new Error("unauthorized");
    await assertScanAccess(scanId, token);
    return;
  } catch {
    // Fall through to session ownership below.
  }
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

    // Resolve signed artifact URLs for all screens
    const screensWithUrls = await Promise.all(
      snapshot.screens.map(async (screen) => {
        const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
        const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
        return {
          ...screen,
          screenshotUrl: screenshotKey ? await signedArtifactUrl(screenshotKey) : undefined,
          fullPageScreenshotUrl: fullPageKey ? await signedArtifactUrl(fullPageKey) : undefined,
        };
      }),
    );

    const cleanSiteUrl = normalizeScanTargetUrl(new URL(snapshot.siteUrl)).toString();
    const siteContext: SiteDiscoveryContext = {
      siteUrl: cleanSiteUrl,
      frontendUrl: cleanSiteUrl,
      adminUrl: `${cleanSiteUrl.replace(/\/+$/, "")}/wp-admin/`,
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
    const plan: AutomationPlan = {
      ...storedPlan,
      sections: ensureFrontendSteps(storedPlan.sections, siteContext),
    };

    const planSteps = plan.sections.flatMap((section) => section.steps);

    // Reconstruct ExecutedSteps (exact, consumption-aware plan matching so
    // each screenshot keeps its own step identity and nothing is dropped)
    const usedPlanStepIds = new Set<string>();
    const executedSteps: ExecutedStep[] = screensWithUrls.map((screen) => {
      const matchedPlanStep = matchScreenToPlanStep(
        { id: screen.id, title: screen.title, url: screen.url },
        planSteps,
        usedPlanStepIds,
      );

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
    try {
      newGuidebook = await synthesizeGuidebook(plan, executedSteps, siteContext, snapshot.understanding);
    } catch (e) {
      console.warn("synthesizeGuidebook error in resynthesize, falling back to blueprint:", e);
      const archetypeKey = detectWebsiteArchetype(siteContext.detectedComponents, siteContext.postTypes, siteContext.adminMenus);
      newGuidebook = synthesizeWithBlueprint(plan, executedSteps, siteContext, ARCHETYPE_BLUEPRINTS[archetypeKey], snapshot.understanding);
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
    }

    return NextResponse.json(
      {
        success: true,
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
