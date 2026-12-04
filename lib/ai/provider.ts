export type LlmProviderName =
  | "gemini"
  | "openai"
  | "anthropic"
  | "groq"
  | "openrouter"
  | "github"
  | "nvidia"
  | "ollama"
  | "custom";

export interface LlmConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  provider?: LlmProviderName;
  customId?: string;
  customName?: string;
}

export interface LlmCallTelemetry {
  provider: string;
  model: string;
  latencyMs: number;
  fallbackErrors: string[];
  at: string;
}

export type LlmMessageContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

let lastTelemetry: LlmCallTelemetry | null = null;
let runtimeSyncExpiry = 0;
let runtimeOverrides: Record<string, string | undefined> = {};
let runtimeCustomProviders: Array<{
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}> = [];

export function getLastLlmCallTelemetry(): LlmCallTelemetry | null {
  return lastTelemetry;
}

function readEffectiveEnv(name: string): string | undefined {
  const over = runtimeOverrides[name];
  if (typeof over === "string" && over.trim().length > 0) return over.trim();
  const raw = process.env[name];
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : undefined;
}

/**
 * Hot-reloads Admin UI saved AI API keys and model preferences from PostgreSQL
 * across both `web` and `worker` containers without requiring container rebuilds.
 */
export async function syncRuntimeAiEnv(force = false): Promise<void> {
  if (process.env.NODE_ENV === "test" && !force) return;
  if (!force && Date.now() < runtimeSyncExpiry) return;
  runtimeSyncExpiry = Date.now() + 15_000;
  try {
    const { getRuntimeAiSettings } = await import("../scans/db");
    const saved = await getRuntimeAiSettings();
    if (!saved) {
      runtimeOverrides = {};
      runtimeCustomProviders = [];
      return;
    }
    runtimeOverrides = {
      LLM_PROVIDER: saved.preferredProvider,
      GEMINI_API_KEY: saved.geminiApiKey,
      GEMINI_MODEL: saved.geminiModel,
      GEMINI_VISION_MODEL: saved.geminiModel,
      OPENAI_API_KEY: saved.openaiApiKey,
      OPENAI_MODEL: saved.openaiModel,
      ANTHROPIC_API_KEY: saved.anthropicApiKey,
      ANTHROPIC_MODEL: saved.anthropicModel,
      GROQ_API_KEY: saved.groqApiKey,
      GROQ_VISION_MODEL: saved.groqVisionModel,
      OPENROUTER_API_KEY: saved.openrouterApiKey,
      OPENROUTER_MODEL: saved.openrouterModel,
      OPENROUTER_VISION_MODEL: saved.openrouterModel,
      NVIDIA_API_KEY: saved.nvidiaApiKey,
      NVIDIA_VISION_MODEL: saved.nvidiaVisionModel,
    };
    runtimeCustomProviders = Array.isArray(saved.customProviders)
      ? saved.customProviders.filter((p) => p && p.id && p.baseUrl && p.apiKey)
      : [];
  } catch {
    // Non-fatal when DB is unavailable (e.g. CLI dry runs)
  }
}

function buildProviderConfig(
  provider: LlmProviderName,
  options: { vision?: boolean } = {},
): LlmConfig | null {
  switch (provider) {
    case "gemini": {
      const key = readEffectiveEnv("GEMINI_API_KEY");
      if (!key) return null;
      const configuredModel = readEffectiveEnv("GEMINI_MODEL");
      const visionOverride = readEffectiveEnv("GEMINI_VISION_MODEL");
      // Never default spatial vision QA to weak `gemini-2.5-flash-lite` unless explicitly overridden via GEMINI_VISION_MODEL;
      // use `gemini-2.5-flash` first for accurate human-eye QA and fall back to `flash-lite` only on 429 quota limits.
      const model = options.vision
        ? visionOverride ||
          (configuredModel && configuredModel !== "gemini-2.5-flash-lite" ? configuredModel : "gemini-2.5-flash")
        : configuredModel || "gemini-2.5-flash";
      return {
        apiKey: key,
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        model,
        provider: "gemini",
      };
    }

    case "openai": {
      const key = readEffectiveEnv("OPENAI_API_KEY");
      if (!key) return null;
      return {
        apiKey: key,
        baseUrl: readEffectiveEnv("OPENAI_BASE_URL") || "https://api.openai.com/v1",
        model: readEffectiveEnv("OPENAI_MODEL") || "gpt-4o",
        provider: "openai",
      };
    }

    case "anthropic": {
      const key = readEffectiveEnv("ANTHROPIC_API_KEY");
      if (!key) return null;
      return {
        apiKey: key,
        baseUrl: readEffectiveEnv("ANTHROPIC_BASE_URL") || "https://api.anthropic.com/v1",
        model: readEffectiveEnv("ANTHROPIC_MODEL") || "claude-sonnet-4-20250514",
        provider: "anthropic",
      };
    }

    case "groq": {
      const key =
        readEffectiveEnv("GROQ_API_KEY") ||
        (readEffectiveEnv("LLM_BASE_URL")?.includes("groq.com") ? readEffectiveEnv("LLM_API_KEY") : undefined);
      if (!key) return null;
      return {
        apiKey: key,
        baseUrl: readEffectiveEnv("GROQ_BASE_URL") || "https://api.groq.com/openai/v1",
        model: options.vision
          ? readEffectiveEnv("GROQ_VISION_MODEL") || "qwen/qwen3.8-27b"
          : readEffectiveEnv("GROQ_MODEL") || "openai/gpt-oss-120b",
        provider: "groq",
      };
    }

    case "openrouter": {
      const key = readEffectiveEnv("OPENROUTER_API_KEY");
      if (!key) return null;
      return {
        apiKey: key,
        baseUrl: readEffectiveEnv("OPENROUTER_BASE_URL") || "https://openrouter.ai/api/v1",
        model: options.vision
          ? readEffectiveEnv("OPENROUTER_VISION_MODEL") || readEffectiveEnv("OPENROUTER_MODEL") || "openrouter/free"
          : readEffectiveEnv("OPENROUTER_MODEL") || "openrouter/free",
        provider: "openrouter",
      };
    }

    case "github": {
      const key = readEffectiveEnv("GITHUB_TOKEN") || readEffectiveEnv("GITHUB_MODELS_API_KEY");
      if (!key) return null;
      return {
        apiKey: key,
        baseUrl: readEffectiveEnv("GITHUB_MODELS_BASE_URL") || "https://models.github.ai/inference",
        model: options.vision
          ? readEffectiveEnv("GITHUB_MODELS_VISION_MODEL") || readEffectiveEnv("GITHUB_MODELS_MODEL") || "gpt-4o-mini"
          : readEffectiveEnv("GITHUB_MODELS_MODEL") || "gpt-4o-mini",
        provider: "github",
      };
    }

    case "nvidia": {
      const key = readEffectiveEnv("NVIDIA_API_KEY");
      if (!key) return null;
      return {
        apiKey: key,
        baseUrl: readEffectiveEnv("NVIDIA_BASE_URL") || "https://integrate.api.nvidia.com/v1",
        model: options.vision
          ? readEffectiveEnv("NVIDIA_VISION_MODEL") || "nvidia/nemotron-3.5-super-vl-120b-a12b"
          : readEffectiveEnv("NVIDIA_REASONING_MODEL") || readEffectiveEnv("NVIDIA_MODEL") || "nvidia/nemotron-3-ultra-550b-a55b",
        provider: "nvidia",
      };
    }

    case "ollama":
      if (!readEffectiveEnv("OLLAMA_MODEL") && !readEffectiveEnv("OLLAMA_BASE_URL")) return null;
      return {
        apiKey: readEffectiveEnv("OLLAMA_API_KEY") || "ollama",
        baseUrl: readEffectiveEnv("OLLAMA_BASE_URL") || "http://127.0.0.1:11434/v1",
        model: readEffectiveEnv("OLLAMA_MODEL") || (options.vision ? "llava" : "kimi-k3:cloud"),
        provider: "ollama",
      };

    case "custom": {
      const key = readEffectiveEnv("LLM_API_KEY");
      const base = readEffectiveEnv("LLM_BASE_URL");
      if (!key || !base) return null;
      return {
        apiKey: key,
        baseUrl: base,
        model: readEffectiveEnv("LLM_MODEL") || "default",
        provider: "custom",
      };
    }
  }
}

export function detectLlmProviderChain(options: { vision?: boolean } = {}): LlmConfig[] {
  const defaultOrder: LlmProviderName[] = [
    "gemini",
    "openai",
    "anthropic",
    "groq",
    "openrouter",
    "nvidia",
    "github",
    "ollama",
    "custom",
  ];

  const requestedRaw = (readEffectiveEnv("LLM_PROVIDER") || "").trim();
  const requested = requestedRaw.toLowerCase() as LlmProviderName | "";
  const ordered: LlmProviderName[] =
    requested && defaultOrder.includes(requested)
      ? [requested, ...defaultOrder.filter((p) => p !== requested)]
      : defaultOrder;

  const customConfigs: LlmConfig[] = runtimeCustomProviders.map((cp) => ({
    apiKey: cp.apiKey,
    baseUrl: cp.baseUrl,
    model: cp.model || "default",
    provider: "custom",
    customId: cp.id,
    customName: cp.name,
  }));

  const preferredCustom = customConfigs.find((c) => c.customId === requestedRaw);
  const otherCustoms = customConfigs.filter((c) => c.customId !== requestedRaw);

  const chain: LlmConfig[] = [];
  if (preferredCustom) chain.push(preferredCustom);
  for (const name of ordered) {
    const cfg = buildProviderConfig(name, options);
    if (cfg && cfg.apiKey) {
      chain.push(cfg);
    }
  }
  chain.push(...otherCustoms);
  return chain;
}

export async function testProviderById(
  providerId: string,
): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  await syncRuntimeAiEnv(true);
  const chain = detectLlmProviderChain({ vision: true });
  const target =
    chain.find((c) => c.customId === providerId) ??
    chain.find((c) => c.provider === providerId);
  if (!target) {
    return { ok: false, detail: "Provider is not configured with an API key", latencyMs: 0 };
  }
  const t0 = Date.now();
  try {
    const messages = [{ role: "user" as const, content: 'Reply with {"ready": true} as JSON.' }];
    const opts = { jsonMode: true, maxTokens: 32, temperature: 0 };
    let usedModel = target.model || "default";
    if (target.provider === "gemini") {
      const res = await callGeminiWithModelFallback(target, messages, opts);
      usedModel = res.model;
    } else if (target.provider === "anthropic") {
      await callAnthropic(target, messages, opts);
    } else {
      await callOpenAiCompatible(target, messages, opts);
    }
    const latencyMs = Date.now() - t0;
    return {
      ok: true,
      detail: `Verified ${target.customName || target.provider} (${usedModel}) in ${latencyMs} ms`,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    return {
      ok: false,
      detail: err instanceof Error ? err.message.slice(0, 140) : "Connection test failed",
      latencyMs,
    };
  }
}

export function detectLlmConfig(options: { vision?: boolean } = {}): LlmConfig | null {
  const chain = detectLlmProviderChain(options);
  return chain[0] ?? null;
}

export async function callLlm(
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number; vision?: boolean } = {},
): Promise<string> {
  await syncRuntimeAiEnv();
  const chain = detectLlmProviderChain({ vision: options.vision });
  if (chain.length === 0) {
    throw new Error(
      "No LLM API key configured (configure Gemini, OpenAI, Anthropic, Groq, or OpenRouter in /worker or .env)",
    );
  }

  const errors: string[] = [];

  for (let i = 0; i < chain.length; i++) {
    const cfg = chain[i];
    const t0 = Date.now();
    try {
      let text: string;
      let usedModel = cfg.model || "default";
      if (cfg.provider === "gemini") {
        const gRes = await callGeminiWithModelFallback(cfg, messages, options);
        text = gRes.text;
        usedModel = gRes.model;
      } else if (cfg.provider === "anthropic") {
        text = await callAnthropic(cfg, messages, options);
      } else {
        text = await callOpenAiCompatible(cfg, messages, options);
      }
      lastTelemetry = {
        provider: cfg.provider || "unknown",
        model: usedModel,
        latencyMs: Date.now() - t0,
        fallbackErrors: [...errors],
        at: new Date().toISOString(),
      };
      return text;
    } catch (err: any) {
      const msg = err?.message || String(err);
      errors.push(`${cfg.provider}(${cfg.model}): ${msg.slice(0, 180)}`);
      if (i < chain.length - 1) {
        const next = chain[i + 1];
        console.warn(
          `[LLM waterfall] ${cfg.provider} (${cfg.model}) failed (${msg.slice(0, 160)}); falling back to ${next.provider} (${next.model})`,
        );
      }
    }
  }

  throw new Error(`All configured LLM providers failed: ${errors.join(" | ")}`);
}

async function callAnthropic(
  config: LlmConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number },
): Promise<string> {
  const url = `${(config.baseUrl || "https://api.anthropic.com/v1").replace(/\/+$/, "")}/messages`;
  const systemMsg = messages.find((m) => m.role === "system");
  const systemText =
    typeof systemMsg?.content === "string"
      ? systemMsg.content
      : Array.isArray(systemMsg?.content)
        ? systemMsg.content.map((p) => (p.type === "text" ? p.text : "")).join("\n")
        : undefined;

  const formatted = messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (typeof m.content === "string") {
        return {
          role: m.role,
          content: options.jsonMode ? `${m.content}\n\nRespond ONLY with valid JSON.` : m.content,
        };
      }
      const blocks = m.content.map((part) => {
        if (part.type === "text") {
          return {
            type: "text",
            text: options.jsonMode ? `${part.text}\n\nRespond ONLY with valid JSON.` : part.text,
          };
        }
        const match = part.image_url.url.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          return {
            type: "image",
            source: { type: "base64", media_type: match[1], data: match[2] },
          };
        }
        return { type: "text", text: "" };
      });
      return { role: m.role, content: blocks };
    });

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.apiKey || "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: config.model || "claude-sonnet-4-20250514",
      max_tokens: options.maxTokens ?? 4096,
      temperature: options.temperature ?? 0.2,
      ...(systemText ? { system: systemText } : {}),
      messages: formatted,
    }),
    signal: AbortSignal.timeout(40_000),
  });

  if (!res.ok) {
    const errTxt = await res.text().catch(() => "");
    throw new Error(`Anthropic call failed (${res.status}): ${errTxt.slice(0, 200)}`);
  }
  const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
  const text = (data.content || [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!text) throw new Error("Empty response from Anthropic");
  return text;
}

async function callOpenAiCompatible(
  config: LlmConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number; vision?: boolean },
): Promise<string> {
  const url = `${config.baseUrl!.replace(/\/+$/, "")}/chat/completions`;

  const tryCall = async (modelName: string, useJsonMode: boolean): Promise<string> => {
    const payload: Record<string, unknown> = {
      model: modelName,
      messages,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens ?? 4096,
    };

    if (useJsonMode) {
      payload.response_format = { type: "json_object" };
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    };

    if (config.provider === "openrouter") {
      headers["HTTP-Referer"] = process.env.APP_URL || "https://guidebook.six.my";
      headers["X-Title"] = "Guidebook Automation";
    }

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      const error = new Error(`LLM call failed (${response.status} ${response.statusText}): ${errorText}`);
      (error as any).status = response.status;
      throw error;
    }

    const rawBody = await response.text();
    let data: any;
    try {
      data = JSON.parse(rawBody);
    } catch {
      throw new Error(`Non-JSON response from ${config.provider}: ${rawBody.slice(0, 120)}`);
    }
    const choice = data.choices?.[0];
    if (choice?.finish_reason === "length") {
      throw new Error("LLM generation truncated: hit max_tokens / length limit.");
    }
    const message = choice?.message;
    let content = message?.content;
    if (!content || typeof content !== "string" || content.trim().length === 0) {
      content = message?.reasoning_content;
    }
    if (!content || typeof content !== "string" || content.trim().length === 0) {
      throw new Error("Invalid or empty response received from LLM");
    }

    return content.trim();
  };

  const primaryModel = config.model || "openai/gpt-oss-120b";
  try {
    return await tryCall(primaryModel, Boolean(options.jsonMode));
  } catch (err: any) {
    if (options.jsonMode && err?.status === 400) {
      return await tryCall(primaryModel, false);
    }
    if (
      err?.status === 429 &&
      config.provider === "groq" &&
      !options.vision &&
      primaryModel !== "openai/gpt-oss-20b"
    ) {
      console.warn("Groq rate limit hit for primary text model, falling back to openai/gpt-oss-20b...");
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return await tryCall("openai/gpt-oss-20b", Boolean(options.jsonMode));
    }
    throw err;
  }
}

async function callGeminiWithModelFallback(
  config: LlmConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number },
): Promise<{ text: string; model: string }> {
  const primary = config.model || "gemini-2.5-flash";
  const candidates = Array.from(
    new Set([primary, "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-flash-latest"]),
  );

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const text = await callGemini({ ...config, model }, messages, options);
      return { text, model };
    } catch (err: any) {
      lastError = err;
      const msg = err?.message || String(err);
      if (/429|quota|rate/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 900));
      }
      const canTryNextModel = /404|403|429|503|not found|no longer available|high demand|unavailable|quota/i.test(msg);
      if (!canTryNextModel || i === candidates.length - 1) {
        throw err;
      }
      console.warn(`[Gemini] model ${model} unavailable (${msg.slice(0, 120)}); trying ${candidates[i + 1]}`);
    }
  }
  throw lastError;
}

async function callGemini(
  config: LlmConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number },
): Promise<string> {
  const model = config.model || "gemini-2.5-flash";
  const url = `${config.baseUrl}/models/${model}:generateContent?key=${config.apiKey}`;

  const parseParts = (content: LlmMessageContent) => {
    if (typeof content === "string") {
      return [{ text: content }];
    }
    return content
      .map((part) => {
        if (part.type === "text") {
          return { text: part.text };
        }
        if (part.type === "image_url") {
          const match = part.image_url.url.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            return {
              inlineData: {
                mimeType: match[1],
                data: match[2],
              },
            };
          }
        }
        return { text: "" };
      })
      .filter((p) => "inlineData" in p || (p as any).text.length > 0);
  };

  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "user" ? "user" : "model",
      parts: parseParts(m.content),
    }));

  const systemMessage = messages.find((m) => m.role === "system");
  const requestedMax = options.maxTokens ?? 4096;
  const is25Flash = /gemini-2\.5-flash/i.test(model);
  const generationConfig: Record<string, unknown> = {
    temperature: options.temperature ?? 0.2,
    maxOutputTokens: is25Flash
      ? requestedMax <= 64
        ? 256
        : Math.max(1280, requestedMax + 512)
      : Math.max(2048, requestedMax + 1536),
    responseMimeType: options.jsonMode ? "application/json" : "text/plain",
  };
  if (is25Flash) {
    // Google API rejects thinkingBudget=256 on 2.5-flash-lite (valid: 0 or 512..24576);
    // thinkingBudget=0 works on both gemini-2.5-flash and gemini-2.5-flash-lite with zero truncation & 3x faster latency.
    generationConfig.thinkingConfig = {
      thinkingBudget: 0,
    };
  }

  const payload: Record<string, unknown> = {
    contents,
    generationConfig,
  };

  if (systemMessage) {
    payload.systemInstruction = {
      parts: parseParts(systemMessage.content),
    };
  }

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`Gemini call failed (${response.status} ${response.statusText}): ${errorText}`);
  }

  const data = await response.json();
  const candidate = data.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") {
    throw new Error("Gemini generation truncated: hit MAX_TOKENS limit.");
  }
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text =
    parts
      .filter((p: any) => !p?.thought && typeof p?.text === "string")
      .map((p: any) => p.text)
      .join("") || parts[0]?.text;
  if (!text || typeof text !== "string") {
    throw new Error("Invalid or empty response from Gemini");
  }

  return text.trim();
}

export function extractJson<T>(text: string): T {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const jsonMatch = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]) as T;
    }
    throw new Error(`Failed to parse JSON response: ${text.slice(0, 300)}`);
  }
}

export async function callVisionLlm(
  params: {
    systemPrompt: string;
    userPrompt: string;
    image: Buffer;
    mimeType?: "image/png" | "image/jpeg";
  },
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  const dataUrl = `data:${params.mimeType || "image/png"};base64,${params.image.toString("base64")}`;
  return callLlm(
    [
      { role: "system", content: params.systemPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: params.userPrompt },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
    { ...options, vision: true },
  );
}
