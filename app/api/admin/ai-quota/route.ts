import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/scans/session";
import { hasCapability } from "@/lib/scans/rbac";
import { getRuntimeAiSettings } from "@/lib/scans/db";
import { syncRuntimeAiEnv } from "@/lib/ai/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface ProviderQuotaItem {
  providerId: string;
  provider: string;
  model: string;
  configured: boolean;
  status: "ok" | "rate_limited" | "error" | "unconfigured";
  detail: string;
  latencyMs?: number;
}

async function checkGeminiModel(model: string, apiKey: string): Promise<ProviderQuotaItem> {
  const start = Date.now();
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "ok" }] }],
          generationConfig: { maxOutputTokens: 1 },
        }),
        signal: AbortSignal.timeout(8_000),
      },
    );
    const ms = Date.now() - start;
    if (res.ok) {
      return { providerId: "gemini", provider: "Google Gemini", model, configured: true, status: "ok", detail: "Available (200 OK)", latencyMs: ms };
    }
    if (res.status === 429) {
      return { providerId: "gemini", provider: "Google Gemini", model, configured: true, status: "rate_limited", detail: "429 Daily/RPM quota exceeded", latencyMs: ms };
    }
    const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    return {
      providerId: "gemini",
      provider: "Google Gemini",
      model,
      configured: true,
      status: "error",
      detail: `${res.status}: ${(j.error?.message || "Request failed").slice(0, 80)}`,
      latencyMs: ms,
    };
  } catch (err) {
    return {
      providerId: "gemini",
      provider: "Google Gemini",
      model,
      configured: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Network error",
      latencyMs: Date.now() - start,
    };
  }
}

async function checkGroq(apiKey: string, model: string): Promise<ProviderQuotaItem> {
  const start = Date.now();
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "ok" }],
        max_tokens: 1,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const ms = Date.now() - start;
    const reqRem = res.headers.get("x-ratelimit-remaining-requests");
    const reqLim = res.headers.get("x-ratelimit-limit-requests");
    const tokRem = res.headers.get("x-ratelimit-remaining-tokens");
    const tokLim = res.headers.get("x-ratelimit-limit-tokens");
    const quotaText =
      reqRem && reqLim
        ? `${reqRem} / ${reqLim} req/day · ${tokRem || "?"} / ${tokLim || "?"} tok/min`
        : res.ok
          ? "Available (200 OK)"
          : `HTTP ${res.status}`;
    return {
      providerId: "groq",
      provider: "Groq",
      model,
      configured: true,
      status: res.ok ? "ok" : res.status === 429 ? "rate_limited" : "error",
      detail: quotaText,
      latencyMs: ms,
    };
  } catch (err) {
    return {
      providerId: "groq",
      provider: "Groq",
      model,
      configured: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Network error",
      latencyMs: Date.now() - start,
    };
  }
}

async function checkOpenRouter(apiKey: string, model: string): Promise<ProviderQuotaItem> {
  const start = Date.now();
  try {
    const res = await fetch("https://openrouter.ai/api/v1/auth/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8_000),
    });
    const ms = Date.now() - start;
    if (!res.ok) {
      return { providerId: "openrouter", provider: "OpenRouter", model, configured: true, status: "error", detail: `HTTP ${res.status}`, latencyMs: ms };
    }
    const j = (await res.json().catch(() => ({}))) as {
      data?: { usage?: number; usage_daily?: number; is_free_tier?: boolean };
    };
    const d = j.data || {};
    const tier = d.is_free_tier ? "Free tier" : "Paid";
    const daily = typeof d.usage_daily === "number" ? `$${d.usage_daily.toFixed(4)} today` : "$0 used";
    return {
      providerId: "openrouter",
      provider: "OpenRouter",
      model,
      configured: true,
      status: "ok",
      detail: `${tier} · ${daily}`,
      latencyMs: ms,
    };
  } catch (err) {
    return {
      providerId: "openrouter",
      provider: "OpenRouter",
      model,
      configured: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Network error",
      latencyMs: Date.now() - start,
    };
  }
}

async function checkOpenAiCompatible(
  providerId: string,
  provider: string,
  baseUrl: string,
  model: string,
  apiKey: string,
): Promise<ProviderQuotaItem> {
  const start = Date.now();
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "ok" }],
        max_tokens: 1,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const ms = Date.now() - start;
    return {
      providerId,
      provider,
      model,
      configured: true,
      status: res.ok ? "ok" : res.status === 429 ? "rate_limited" : "error",
      detail: res.ok ? "Available (200 OK)" : `HTTP ${res.status}`,
      latencyMs: ms,
    };
  } catch (err) {
    return {
      providerId,
      provider,
      model,
      configured: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Network error",
      latencyMs: Date.now() - start,
    };
  }
}

async function checkAnthropic(apiKey: string, model: string): Promise<ProviderQuotaItem> {
  const start = Date.now();
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1,
        messages: [{ role: "user", content: "ok" }],
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const ms = Date.now() - start;
    return {
      providerId: "anthropic",
      provider: "Anthropic Claude",
      model,
      configured: true,
      status: res.ok ? "ok" : res.status === 429 ? "rate_limited" : "error",
      detail: res.ok ? "Available (200 OK)" : `HTTP ${res.status}`,
      latencyMs: ms,
    };
  } catch (err) {
    return {
      providerId: "anthropic",
      provider: "Anthropic Claude",
      model,
      configured: true,
      status: "error",
      detail: err instanceof Error ? err.message : "Network error",
      latencyMs: Date.now() - start,
    };
  }
}

export async function GET(request: Request) {
  const user = await getRequestUser(request);
  if (!hasCapability(user, "worker.read")) {
    return NextResponse.json({ error: "Developer access required" }, { status: 403 });
  }

  await syncRuntimeAiEnv(true);
  const saved = await getRuntimeAiSettings().catch(() => null);
  const geminiKey = saved?.geminiApiKey || process.env.GEMINI_API_KEY;
  const groqKey = saved?.groqApiKey || process.env.GROQ_API_KEY;
  const openrouterKey = saved?.openrouterApiKey || process.env.OPENROUTER_API_KEY;
  const nvidiaKey = saved?.nvidiaApiKey || process.env.NVIDIA_API_KEY;
  const openaiKey = saved?.openaiApiKey || process.env.OPENAI_API_KEY;
  const anthropicKey = saved?.anthropicApiKey || process.env.ANTHROPIC_API_KEY;

  const geminiModel = saved?.geminiModel || process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const groqModel = saved?.groqVisionModel || process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
  const openrouterModel = saved?.openrouterModel || process.env.OPENROUTER_VISION_MODEL || process.env.OPENROUTER_MODEL || "openrouter/free";
  const nvidiaModel = saved?.nvidiaVisionModel || process.env.NVIDIA_VISION_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b";
  const openaiModel = saved?.openaiModel || process.env.OPENAI_MODEL || "gpt-4o";
  const anthropicModel = saved?.anthropicModel || process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";

  const tasks: Array<Promise<ProviderQuotaItem>> = [];

  if (geminiKey) {
    tasks.push(checkGeminiModel(geminiModel, geminiKey));
    if (geminiModel !== "gemini-2.5-flash-lite") {
      tasks.push(checkGeminiModel("gemini-2.5-flash-lite", geminiKey));
    }
  }
  if (groqKey) tasks.push(checkGroq(groqKey, groqModel));
  if (openrouterKey) tasks.push(checkOpenRouter(openrouterKey, openrouterModel));
  if (nvidiaKey) {
    tasks.push(
      checkOpenAiCompatible("nvidia", "NVIDIA NIM", "https://integrate.api.nvidia.com/v1", nvidiaModel, nvidiaKey),
    );
  }
  if (openaiKey) {
    tasks.push(
      checkOpenAiCompatible("openai", "OpenAI", "https://api.openai.com/v1", openaiModel, openaiKey),
    );
  }
  if (anthropicKey) tasks.push(checkAnthropic(anthropicKey, anthropicModel));

  const customs = Array.isArray(saved?.customProviders) ? saved.customProviders : [];
  for (const cp of customs) {
    if (cp.apiKey && cp.baseUrl) {
      tasks.push(checkOpenAiCompatible(cp.id, cp.name, cp.baseUrl, cp.model || "default", cp.apiKey));
    }
  }

  const providers = await Promise.all(tasks);
  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    providers,
  });
}
