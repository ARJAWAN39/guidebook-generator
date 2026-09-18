export interface LlmConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  provider?: "groq" | "nvidia" | "openai" | "gemini" | "ollama" | "custom";
}

export type LlmMessageContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

export function detectLlmConfig(options: { vision?: boolean } = {}): LlmConfig | null {
  const provider = (process.env.LLM_PROVIDER || "").toLowerCase();

  if (provider === "gemini") {
    return {
      apiKey: process.env.GEMINI_API_KEY,
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      model: process.env.GEMINI_MODEL || "gemini-3.6-flash",
      provider: "gemini",
    };
  }

  if (provider === "groq") {
    return {
      apiKey: process.env.GROQ_API_KEY || process.env.LLM_API_KEY,
      baseUrl: process.env.GROQ_BASE_URL || process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1",
      model: process.env.GROQ_MODEL || process.env.LLM_MODEL || (options.vision ? "llama-3.2-11b-vision-preview" : "openai/gpt-oss-120b"),
      provider: "groq",
    };
  }

  if (provider === "openai") {
    return {
      apiKey: process.env.OPENAI_API_KEY,
      baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
      model: process.env.OPENAI_MODEL || "gpt-4o",
      provider: "openai",
    };
  }

  if (provider === "ollama") {
    return {
      apiKey: process.env.OLLAMA_API_KEY || "ollama",
      baseUrl: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
      model: process.env.OLLAMA_MODEL || (options.vision ? "llava" : "kimi-k3:cloud"),
      provider: "ollama",
    };
  }

  if (provider === "nvidia") {
    return {
      apiKey: process.env.NVIDIA_API_KEY,
      baseUrl: process.env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1",
      model: options.vision
        ? process.env.NVIDIA_VISION_MODEL || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"
        : process.env.NVIDIA_REASONING_MODEL || process.env.NVIDIA_MODEL || "nvidia/nemotron-3-ultra-550b-a55b",
      provider: "nvidia",
    };
  }

  // Fallback detection based on configured API keys when LLM_PROVIDER is not set:
  if (process.env.GEMINI_API_KEY) {
    return {
      apiKey: process.env.GEMINI_API_KEY,
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      model: process.env.GEMINI_MODEL || "gemini-3.6-flash",
      provider: "gemini",
    };
  }

  if (process.env.GROQ_API_KEY || (process.env.LLM_BASE_URL?.includes("groq.com") && process.env.LLM_API_KEY)) {
    return {
      apiKey: process.env.GROQ_API_KEY || process.env.LLM_API_KEY,
      baseUrl: process.env.GROQ_BASE_URL || process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1",
      model: process.env.GROQ_MODEL || process.env.LLM_MODEL || (options.vision ? "llama-3.2-11b-vision-preview" : "openai/gpt-oss-120b"),
      provider: "groq",
    };
  }

  if (process.env.OPENAI_API_KEY) {
    return {
      apiKey: process.env.OPENAI_API_KEY,
      baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
      model: process.env.OPENAI_MODEL || "gpt-4o",
      provider: "openai",
    };
  }

  if (process.env.OLLAMA_MODEL || process.env.OLLAMA_BASE_URL) {
    return {
      apiKey: process.env.OLLAMA_API_KEY || "ollama",
      baseUrl: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
      model: process.env.OLLAMA_MODEL || (options.vision ? "llava" : "kimi-k3:cloud"),
      provider: "ollama",
    };
  }

  if (process.env.NVIDIA_API_KEY) {
    return {
      apiKey: process.env.NVIDIA_API_KEY,
      baseUrl: process.env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1",
      model: options.vision
        ? process.env.NVIDIA_VISION_MODEL || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"
        : process.env.NVIDIA_REASONING_MODEL || process.env.NVIDIA_MODEL || "nvidia/nemotron-3-ultra-550b-a55b",
      provider: "nvidia",
    };
  }

  if (process.env.LLM_API_KEY && process.env.LLM_BASE_URL) {
    return {
      apiKey: process.env.LLM_API_KEY,
      baseUrl: process.env.LLM_BASE_URL,
      model: process.env.LLM_MODEL || "default",
      provider: "custom",
    };
  }

  return null;
}

export async function callLlm(
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number; vision?: boolean } = {}
): Promise<string> {
  const config = detectLlmConfig({ vision: options.vision });
  if (!config || !config.apiKey) {
    throw new Error("No LLM API key configured (set NVIDIA_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY)");
  }

  if (config.provider === "gemini") {
    try {
      return await callGemini(config, messages, options);
    } catch (err: any) {
      const isRecoverableError = /429|502|503|quota|resource_exhausted|rate limit|high demand|unavailable|overloaded/i.test(err?.message || "");
      if (isRecoverableError && process.env.GROQ_API_KEY) {
        console.warn("Gemini temporary error/quota limit hit, falling back to Groq:", err?.message);
        const groqConfig: LlmConfig = {
          apiKey: process.env.GROQ_API_KEY,
          baseUrl: process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1",
          model: options.vision
            ? "llama-3.2-11b-vision-preview"
            : (process.env.GROQ_MODEL || "openai/gpt-oss-120b"),
          provider: "groq",
        };
        return await callOpenAiCompatible(groqConfig, messages, options);
      }
      throw err;
    }
  }

  return callOpenAiCompatible(config, messages, options);
}

async function callOpenAiCompatible(
  config: LlmConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number }
): Promise<string> {
  const url = `${config.baseUrl!.replace(/\/+$/, "")}/chat/completions`;

  const tryCall = async (modelName: string): Promise<string> => {
    const payload: Record<string, unknown> = {
      model: modelName,
      messages,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens ?? 4096,
    };

    if (options.jsonMode) {
      payload.response_format = { type: "json_object" };
    }

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      const error = new Error(`LLM call failed (${response.status} ${response.statusText}): ${errorText}`);
      (error as any).status = response.status;
      throw error;
    }

    const data = await response.json();
    const choice = data.choices?.[0];
    if (choice?.finish_reason === "length") {
      throw new Error("LLM generation truncated: hit max_tokens / length limit.");
    }
    const message = choice?.message;
    let content = message?.content;
    if (!content || typeof content !== "string" || content.trim().length === 0) {
      content = message?.reasoning_content;
    }
    if (!content || typeof content !== "string") {
      throw new Error("Invalid or empty response received from LLM");
    }

    return content.trim();
  };

  try {
    return await tryCall(config.model || "openai/gpt-oss-120b");
  } catch (err: any) {
    if (err?.status === 429 && config.provider === "groq" && config.model !== "openai/gpt-oss-20b") {
      console.warn("Groq rate limit hit for primary model, falling back to openai/gpt-oss-20b...");
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return await tryCall("openai/gpt-oss-20b");
    }
    throw err;
  }
}

async function callGemini(
  config: LlmConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: LlmMessageContent }>,
  options: { jsonMode?: boolean; temperature?: number; maxTokens?: number }
): Promise<string> {
  const model = config.model || "gemini-3.6-flash";
  const url = `${config.baseUrl}/models/${model}:generateContent?key=${config.apiKey}`;

  const parseParts = (content: LlmMessageContent) => {
    if (typeof content === "string") {
      return [{ text: content }];
    }
    return content.map((part) => {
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
    }).filter((p) => "inlineData" in p || (p as any).text.length > 0);
  };

  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "user" ? "user" : "model",
      parts: parseParts(m.content),
    }));

  const systemMessage = messages.find((m) => m.role === "system");

  const payload: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: options.temperature ?? 0.2,
      maxOutputTokens: options.maxTokens ?? 8192,
      responseMimeType: options.jsonMode ? "application/json" : "text/plain",
    },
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
    signal: AbortSignal.timeout(60_000),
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
  const text = candidate?.content?.parts?.[0]?.text;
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
