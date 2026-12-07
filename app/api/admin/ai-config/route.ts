import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/scans/session";
import { hasCapability } from "@/lib/scans/rbac";
import {
  getRuntimeAiSettings,
  recordAuditEvent,
  saveRuntimeAiSettings,
  type CustomAiProvider,
  type RuntimeAiSettings,
} from "@/lib/scans/db";
import { callLlm, getLastLlmCallTelemetry, syncRuntimeAiEnv, testProviderById } from "@/lib/ai/provider";
import { HttpBodyError, readJsonBody } from "@/lib/scans/http";
import { assertPublicHttpUrl } from "@/lib/scans/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function maskSecret(val?: string): string | null {
  if (!val || val.trim().length === 0) return null;
  const clean = val.trim();
  if (clean.length <= 8) return `•••• (${clean.length} chars)`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)} (${clean.length} chars)`;
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function slugifyProviderId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `custom-${base || "provider"}-${Date.now().toString(36).slice(-4)}`;
}

function buildMaskedSummary(saved: RuntimeAiSettings | null) {
  const eff = (overrideVal: string | undefined, envName: string) => overrideVal || process.env[envName];
  const customs = Array.isArray(saved?.customProviders) ? saved.customProviders : [];
  return {
    preferredProvider: saved?.preferredProvider || process.env.LLM_PROVIDER || "gemini",
    geminiModel:
      saved?.geminiModel ||
      (process.env.GEMINI_MODEL && process.env.GEMINI_MODEL !== "gemini-2.5-flash-lite"
        ? process.env.GEMINI_MODEL
        : "gemini-2.5-flash"),
    openaiModel: saved?.openaiModel || process.env.OPENAI_MODEL || "gpt-4o",
    anthropicModel: saved?.anthropicModel || process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514",
    groqVisionModel: saved?.groqVisionModel || process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b",
    openrouterModel: saved?.openrouterModel || process.env.OPENROUTER_MODEL || "openrouter/free",
    nvidiaVisionModel:
      saved?.nvidiaVisionModel || process.env.NVIDIA_VISION_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b",
    keys: {
      gemini: {
        configured: Boolean(eff(saved?.geminiApiKey, "GEMINI_API_KEY")),
        masked: maskSecret(eff(saved?.geminiApiKey, "GEMINI_API_KEY")),
        source: saved?.geminiApiKey ? "database" : process.env.GEMINI_API_KEY ? "env" : "none",
      },
      groq: {
        configured: Boolean(eff(saved?.groqApiKey, "GROQ_API_KEY")),
        masked: maskSecret(eff(saved?.groqApiKey, "GROQ_API_KEY")),
        source: saved?.groqApiKey ? "database" : process.env.GROQ_API_KEY ? "env" : "none",
      },
      openrouter: {
        configured: Boolean(eff(saved?.openrouterApiKey, "OPENROUTER_API_KEY")),
        masked: maskSecret(eff(saved?.openrouterApiKey, "OPENROUTER_API_KEY")),
        source: saved?.openrouterApiKey ? "database" : process.env.OPENROUTER_API_KEY ? "env" : "none",
      },
      nvidia: {
        configured: Boolean(eff(saved?.nvidiaApiKey, "NVIDIA_API_KEY")),
        masked: maskSecret(eff(saved?.nvidiaApiKey, "NVIDIA_API_KEY")),
        source: saved?.nvidiaApiKey ? "database" : process.env.NVIDIA_API_KEY ? "env" : "none",
      },
      openai: {
        configured: Boolean(eff(saved?.openaiApiKey, "OPENAI_API_KEY")),
        masked: maskSecret(eff(saved?.openaiApiKey, "OPENAI_API_KEY")),
        source: saved?.openaiApiKey ? "database" : process.env.OPENAI_API_KEY ? "env" : "none",
      },
      anthropic: {
        configured: Boolean(eff(saved?.anthropicApiKey, "ANTHROPIC_API_KEY")),
        masked: maskSecret(eff(saved?.anthropicApiKey, "ANTHROPIC_API_KEY")),
        source: saved?.anthropicApiKey ? "database" : process.env.ANTHROPIC_API_KEY ? "env" : "none",
      },
    },
    customProviders: customs.map((cp) => ({
      id: cp.id,
      name: cp.name,
      baseUrl: cp.baseUrl,
      model: cp.model,
      configured: Boolean(cp.apiKey),
      masked: maskSecret(cp.apiKey),
      source: "database" as const,
    })),
  };
}

export async function GET(request: Request) {
  const user = await getRequestUser(request);
  if (!user || !hasCapability(user, "worker.read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const saved = await getRuntimeAiSettings();
  return NextResponse.json(buildMaskedSummary(saved), { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request) {
  const user = await getRequestUser(request);
  if (!user || !hasCapability(user, "worker.restart")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await readJsonBody<
      Partial<RuntimeAiSettings> & {
        testPing?: boolean;
        testProviderId?: string;
        clearKeys?: string[];
        upsertCustomProvider?: {
          id?: string;
          name?: string;
          baseUrl?: string;
          model?: string;
          apiKey?: string;
        };
        deleteCustomProviderId?: string;
      }
    >(request, 16 * 1024);

    // Fast path: test an existing provider without overwriting settings
    if (body.testProviderId && !body.upsertCustomProvider && !body.deleteCustomProviderId && !body.clearKeys && Object.keys(body).length === 1) {
      const pingResult = await testProviderById(body.testProviderId);
      const saved = await getRuntimeAiSettings();
      return NextResponse.json({ ...buildMaskedSummary(saved), pingResult });
    }

    const existing = (await getRuntimeAiSettings()) || {};
    const next: RuntimeAiSettings = {
      ...existing,
      customProviders: Array.isArray(existing.customProviders) ? [...existing.customProviders] : [],
    };

    if (typeof body.preferredProvider === "string" && body.preferredProvider.trim()) {
      next.preferredProvider = body.preferredProvider.trim();
    }
    if (typeof body.geminiModel === "string" && body.geminiModel.trim()) next.geminiModel = body.geminiModel.trim();
    if (typeof body.openaiModel === "string" && body.openaiModel.trim()) next.openaiModel = body.openaiModel.trim();
    if (typeof body.anthropicModel === "string" && body.anthropicModel.trim()) next.anthropicModel = body.anthropicModel.trim();
    if (typeof body.groqVisionModel === "string" && body.groqVisionModel.trim()) next.groqVisionModel = body.groqVisionModel.trim();
    if (typeof body.openrouterModel === "string" && body.openrouterModel.trim()) next.openrouterModel = body.openrouterModel.trim();
    if (typeof body.nvidiaVisionModel === "string" && body.nvidiaVisionModel.trim()) next.nvidiaVisionModel = body.nvidiaVisionModel.trim();

    if (typeof body.geminiApiKey === "string" && body.geminiApiKey.trim()) next.geminiApiKey = body.geminiApiKey.trim();
    if (typeof body.openaiApiKey === "string" && body.openaiApiKey.trim()) next.openaiApiKey = body.openaiApiKey.trim();
    if (typeof body.anthropicApiKey === "string" && body.anthropicApiKey.trim()) next.anthropicApiKey = body.anthropicApiKey.trim();
    if (typeof body.groqApiKey === "string" && body.groqApiKey.trim()) next.groqApiKey = body.groqApiKey.trim();
    if (typeof body.openrouterApiKey === "string" && body.openrouterApiKey.trim()) next.openrouterApiKey = body.openrouterApiKey.trim();
    if (typeof body.nvidiaApiKey === "string" && body.nvidiaApiKey.trim()) next.nvidiaApiKey = body.nvidiaApiKey.trim();

    if (Array.isArray(body.clearKeys)) {
      for (const k of body.clearKeys) {
        if (k === "gemini") delete next.geminiApiKey;
        if (k === "openai") delete next.openaiApiKey;
        if (k === "anthropic") delete next.anthropicApiKey;
        if (k === "groq") delete next.groqApiKey;
        if (k === "openrouter") delete next.openrouterApiKey;
        if (k === "nvidia") delete next.nvidiaApiKey;
      }
    }

    let createdCustomId: string | undefined;
    if (body.upsertCustomProvider) {
      const cp = body.upsertCustomProvider;
      const name = (cp.name || "").trim();
      const baseUrl = (cp.baseUrl || "").trim().replace(/\/+$/, "");
      const model = (cp.model || "").trim();
      const apiKeyInput = (cp.apiKey || "").trim();

      if (!name) return NextResponse.json({ error: "Provider name is required" }, { status: 400 });
      if (!baseUrl || !isValidHttpUrl(baseUrl)) {
        return NextResponse.json({ error: "Enter a valid http:// or https:// base URL" }, { status: 400 });
      }
      try {
        await assertPublicHttpUrl(baseUrl);
      } catch {
        return NextResponse.json({ error: "Custom provider base URL must resolve to a public address" }, { status: 400 });
      }
      if (!model) return NextResponse.json({ error: "Model ID is required" }, { status: 400 });

      const list = next.customProviders || [];
      const existingIdx = cp.id ? list.findIndex((item) => item.id === cp.id) : -1;
      if (existingIdx >= 0) {
        const prev = list[existingIdx];
        const updated: CustomAiProvider = {
          id: prev.id,
          name,
          baseUrl,
          model,
          apiKey: apiKeyInput || prev.apiKey,
        };
        list[existingIdx] = updated;
        createdCustomId = updated.id;
      } else {
        if (!apiKeyInput) {
          return NextResponse.json({ error: "API key is required for a new provider" }, { status: 400 });
        }
        const id = slugifyProviderId(name);
        list.push({ id, name, baseUrl, model, apiKey: apiKeyInput });
        createdCustomId = id;
      }
      next.customProviders = list;
    }

    if (typeof body.deleteCustomProviderId === "string" && body.deleteCustomProviderId.trim()) {
      const targetId = body.deleteCustomProviderId.trim();
      next.customProviders = (next.customProviders || []).filter((item) => item.id !== targetId);
      if (next.preferredProvider === targetId) {
        next.preferredProvider = "gemini";
      }
    }

    await saveRuntimeAiSettings(next);
    await syncRuntimeAiEnv(true);

    await recordAuditEvent({
      actor: user,
      action: "ai_config.updated",
      targetType: "system",
      targetId: "ai_config",
      metadata: {
        preferredProvider: next.preferredProvider,
        customCount: (next.customProviders || []).length,
        cleared: body.clearKeys,
        deletedCustom: body.deleteCustomProviderId,
      },
    }).catch(() => undefined);

    let pingResult: { ok: boolean; detail: string } | undefined;
    if (body.testProviderId) {
      pingResult = await testProviderById(body.testProviderId);
    } else if (body.testPing) {
      try {
        const reply = await callLlm(
          [{ role: "user", content: 'Reply with {"ready": true} as JSON.' }],
          { jsonMode: true, maxTokens: 32, temperature: 0, vision: true },
        );
        const tel = getLastLlmCallTelemetry();
        pingResult = {
          ok: true,
          detail: `Verified ${tel?.provider || "AI"} (${tel?.model || "model"}) in ${tel?.latencyMs ?? 0} ms: ${reply.slice(0, 60)}`,
        };
      } catch (err) {
        pingResult = {
          ok: false,
          detail: err instanceof Error ? err.message : "AI verification ping failed",
        };
      }
    }

    return NextResponse.json({
      ...buildMaskedSummary(next),
      createdCustomId,
      pingResult,
    });
  } catch (error) {
    if (error instanceof HttpBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Failed to save AI configuration", error);
    return NextResponse.json({ error: "Failed to save AI configuration" }, { status: 500 });
  }
}
