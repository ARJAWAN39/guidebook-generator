import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createAccessToken, hashAccessToken } from "@/lib/scans/crypto";
import {
  cloneScanScreens,
  createScanRecord,
  deleteScanRecord,
  findLatestCompletedScan,
  getScanSnapshot, recordAuditEvent,
  getUserScans,
  updateScan,
} from "@/lib/scans/db";
import { deleteArtifact, putCredentials } from "@/lib/scans/object-store";
import { screenshotApiUrl } from "@/lib/scans/guidebook-urls";
import { enqueueScan } from "@/lib/scans/queue";
import { matchPlanStep } from "@/lib/scans/plan-match";
import { assertPublicHttpUrl, normalizeSiteUrl } from "@/lib/scans/security";
import { createScanSchema, DEFAULT_SCAN_LIMITS } from "@/lib/scans/types";
import { synthesizeGuidebook, synthesizeWithBlueprint, type ExecutedStep, type GuidebookOutput } from "@/lib/ai/synthesizer";
import { detectWebsiteArchetype, ARCHETYPE_BLUEPRINTS } from "@/lib/ai/archetypes";
import type { AutomationPlan, SiteDiscoveryContext } from "@/lib/ai/planner";
import { hasCapability } from "@/lib/scans/rbac";
import { getRequestUser } from "@/lib/scans/session";
import { resolvePreset } from "@/lib/presets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const authUser = await getRequestUser(request);
    if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const scans = await getUserScans(authUser.role === "developer" || authUser.role === "admin" ? undefined : authUser.id);
    return NextResponse.json({ scans });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list scans";
    return NextResponse.json({ error: message }, { status: 500 });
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
    const authUser = await getRequestUser(request);
    if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const parsed = createScanSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid scan request", issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) },
        { status: 400 },
      );
    }

    const presetResolution = parsed.data.presetId ? resolvePreset(parsed.data.presetId) : undefined;
    if (presetResolution && !presetResolution.ok) {
      return NextResponse.json({ error: presetResolution.reason === "unconfigured" ? "This preset is not configured" : "Unknown preset" }, { status: 400 });
    }
    const resolvedSiteUrl = presetResolution?.ok ? presetResolution.preset.siteUrl : parsed.data.siteUrl;
    const resolvedUsername = presetResolution?.ok ? presetResolution.preset.username : parsed.data.username;
    const resolvedPassword = presetResolution?.ok ? presetResolution.password : parsed.data.password;
    const resolvedApiKey = parsed.data.apiKey;

    const hasPasswordAuth = Boolean(resolvedSiteUrl && resolvedUsername && resolvedPassword);
    const hasBridgeAuth = Boolean(resolvedSiteUrl && resolvedApiKey);

    if (!hasPasswordAuth && !hasBridgeAuth) {
      return NextResponse.json({ error: "Either Site URL + Bridge API Key OR Site URL + Username + Password are required" }, { status: 400 });
    }
    if (parsed.data.fastTestMode && !hasCapability(authUser, "scan.fast_clone")) {
      return NextResponse.json({ error: "Existing-evidence preview requires Administrator or Developer access" }, { status: 403 });
    }
    const target = await assertPublicHttpUrl(normalizeSiteUrl(resolvedSiteUrl!));
    const scanId = randomUUID();
    const accessToken = createAccessToken();
    const limits = {
      ...DEFAULT_SCAN_LIMITS,
      ...parsed.data.limits,
      guideProfile: parsed.data.guideProfile ?? "informative",
      guideAddons: parsed.data.guideAddons ?? [],
    };
    let secretRef: string | undefined;

    try {
      secretRef = await putCredentials(scanId, {
        username: resolvedUsername,
        password: resolvedPassword,
        apiKey: resolvedApiKey,
      });

      // Fast Test Mode: If enabled, fast-track using previous verified screen evidence
      if (parsed.data.fastTestMode) {
        const cachedScanId = await findLatestCompletedScan(
          target.origin,
          hasCapability(authUser, "scan.read.all") ? undefined : authUser.id,
        );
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
              userId: authUser.id,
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
                  screenshotUrl: screenshotKey ? screenshotApiUrl(scanId, screenshotKey) : undefined,
                  fullPageScreenshotUrl: fullPageKey ? screenshotApiUrl(scanId, fullPageKey) : undefined,
                };
              }),
            );

            const planSteps = cachedSnapshot.plan?.sections.flatMap((section) => section.steps) || [];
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
                  annotatedLabels: (screen.metadata.labels as string[]) || [],
                },
              };
            });

            const siteContext: SiteDiscoveryContext = {
              siteUrl: target.toString(),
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

            await recordAuditEvent({ actor: authUser, action: "scan.created_from_existing_evidence", targetType: "scan", targetId: scanId, metadata: { siteUrl: target.toString() } });

            return NextResponse.json(
              {
                scanId,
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
        userId: authUser.id,
      });
      await enqueueScan(scanId);
      await recordAuditEvent({ actor: authUser, action: "scan.created", targetType: "scan", targetId: scanId, metadata: { siteUrl: target.toString() } });
    } catch (error) {
      if (secretRef) await deleteArtifact(secretRef).catch(() => undefined);
      await deleteScanRecord(scanId).catch(() => undefined);
      throw error;
    }

    return NextResponse.json(
      {
        scanId,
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
