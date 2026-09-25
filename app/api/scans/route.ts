import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createAccessToken, hashAccessToken } from "@/lib/scans/crypto";
import {
  cloneScanScreens,
  createScanRecord,
  deleteScanRecord,
  findLatestCompletedScan,
  getScanSnapshot,
  listUserScans,
  updateScan,
} from "@/lib/scans/db";
import { getRequestUser } from "@/lib/scans/session";
import { deleteArtifact, putCredentials, signedArtifactUrl } from "@/lib/scans/object-store";
import { enqueueScan } from "@/lib/scans/queue";
import { assertPublicHttpUrl, normalizeScanTargetUrl, normalizeSiteUrl } from "@/lib/scans/security";
import { createScanSchema, DEFAULT_SCAN_LIMITS } from "@/lib/scans/types";
import { synthesizeGuidebook, synthesizeWithBlueprint, matchScreenToPlanStep, type ExecutedStep, type GuidebookOutput } from "@/lib/ai/synthesizer";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "@/lib/ai/archetypes";
import type { AutomationPlan, SiteDiscoveryContext } from "@/lib/ai/planner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const scans = await listUserScans(user.id);
    return NextResponse.json({ scans }, { headers: { "Cache-Control": "no-store, private" } });
  } catch {
    return NextResponse.json({ error: "The scan service is temporarily unavailable" }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 16_384) {
    return NextResponse.json({ error: "Request body is too large" }, { status: 413 });
  }

  try {
    const parsed = createScanSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid scan request", issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) },
        { status: 400 },
      );
    }

    const target = normalizeScanTargetUrl(await assertPublicHttpUrl(normalizeSiteUrl(parsed.data.siteUrl)));
    // Attribute the scan to the signed-in dashboard user when present.
    // Anonymous scans keep working exactly as before (userId stays null).
    const ownerUser = await getRequestUser(request).catch(() => undefined);
    const scanId = randomUUID();
    const accessToken = createAccessToken();
    const limits = { ...DEFAULT_SCAN_LIMITS, ...parsed.data.limits };
    let secretRef: string | undefined;

    try {
      secretRef = await putCredentials(scanId, { username: parsed.data.username, password: parsed.data.password });

      // Fast Test Mode: If enabled, fast-track using previous verified screen evidence
      if (parsed.data.fastTestMode) {
        const cachedScanId = await findLatestCompletedScan(target.origin);
        if (cachedScanId) {
          const cachedSnapshot = await getScanSnapshot(cachedScanId);
          if (cachedSnapshot && cachedSnapshot.screens.length > 0) {
            await createScanRecord({
              id: scanId,
              accessTokenHash: hashAccessToken(accessToken),
              siteUrl: target.toString(),
              siteOrigin: target.origin,
              prompt: parsed.data.prompt || cachedSnapshot.prompt,
              limits,
              secretRef,
              expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
              userId: ownerUser?.id,
            });

            await updateScan(scanId, {
              status: "completed",
              stage: "complete",
              title: cachedSnapshot.title || "WordPress User Guide",
              detectedComponents: cachedSnapshot.detectedComponents || [],
              automationPlan: cachedSnapshot.plan,
              systemUnderstanding: cachedSnapshot.understanding,
              coverage: cachedSnapshot.coverage,
            });

            await cloneScanScreens(cachedScanId, scanId);

            const screensWithUrls = await Promise.all(
              cachedSnapshot.screens.map(async (screen) => {
                const screenshotKey = typeof screen.metadata.screenshotKey === "string" ? screen.metadata.screenshotKey : undefined;
                const fullPageKey = typeof screen.metadata.fullPageKey === "string" ? screen.metadata.fullPageKey : undefined;
                return {
                  ...screen,
                  screenshotUrl: screenshotKey ? await signedArtifactUrl(screenshotKey) : undefined,
                  fullPageScreenshotUrl: fullPageKey ? await signedArtifactUrl(fullPageKey) : undefined,
                };
              }),
            );

            const planSteps = cachedSnapshot.plan?.sections.flatMap((section) => section.steps) || [];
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
                  annotatedLabels: (screen.metadata.labels as string[]) || [],
                },
              };
            });

            const siteContext: SiteDiscoveryContext = {
              siteUrl: target.toString(),
              frontendUrl: target.toString(),
              adminUrl: `${target.origin}/wp-admin/`,
              siteTitle: cachedSnapshot.title || "Website",
              adminMenus: [],
              detectedComponents: cachedSnapshot.detectedComponents || [],
              postTypes: [],
            };

            const plan: AutomationPlan = cachedSnapshot.plan || {
              prompt: parsed.data.prompt || "",
              guideTitle: `${cachedSnapshot.title || "Website"} - User Guide`,
              summary: `${cachedSnapshot.understanding?.workflowSummary || "Complete website user guide."}`,
              targetAudience: "Website Administrator & Content Manager",
              sections: [],
            };

            let newGuidebook: GuidebookOutput;
            try {
              newGuidebook = await synthesizeGuidebook(plan, executedSteps, siteContext, cachedSnapshot.understanding);
            } catch {
              const archetypeKey = detectWebsiteArchetype(siteContext.detectedComponents, siteContext.postTypes, siteContext.adminMenus);
              newGuidebook = synthesizeWithBlueprint(plan, executedSteps, siteContext, ARCHETYPE_BLUEPRINTS[archetypeKey], cachedSnapshot.understanding);
            }

            await updateScan(scanId, {
              generatedGuidebook: newGuidebook,
              completed: true,
            });

            return NextResponse.json(
              {
                scanId,
                accessToken,
                statusUrl: `/api/scans/${scanId}`,
                expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString(),
              },
              { status: 202, headers: { "Cache-Control": "no-store" } },
            );
          }
        }
      }

      // Standard Full Live Scan
      await createScanRecord({
        id: scanId,
        accessTokenHash: hashAccessToken(accessToken),
        siteUrl: target.toString(),
        siteOrigin: target.origin,
        prompt: parsed.data.prompt,
        limits,
        secretRef,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
        userId: ownerUser?.id,
      });
      await enqueueScan(scanId);
    } catch (error) {
      if (secretRef) await deleteArtifact(secretRef).catch(() => undefined);
      await deleteScanRecord(scanId).catch(() => undefined);
      throw error;
    }

    return NextResponse.json(
      {
        scanId,
        accessToken,
        statusUrl: `/api/scans/${scanId}`,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString(),
      },
      { status: 202, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create scan";
    const isInputError = /HTTPS|private|reserved|routable|destination|URL/i.test(message);
    return NextResponse.json(
      { error: isInputError ? message : "The scan service is not configured or temporarily unavailable" },
      { status: isInputError ? 400 : 503 },
    );
  }
}
