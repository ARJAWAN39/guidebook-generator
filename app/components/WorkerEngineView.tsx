"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type WorkerStatus = { running: boolean; status: string; startedAt?: string; container: string };
type BuiltInId = "gemini" | "groq" | "openrouter" | "nvidia" | "openai" | "anthropic";

type ProviderQuotaItem = {
  providerId: string;
  provider: string;
  model: string;
  configured: boolean;
  status: "ok" | "rate_limited" | "error" | "unconfigured";
  detail: string;
  latencyMs?: number;
};

type MaskedKeyState = {
  configured: boolean;
  masked: string | null;
  source: "database" | "env" | "none";
};

type CustomProviderSummary = {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  configured: boolean;
  masked: string | null;
  source: "database";
};

type AiConfigSummary = {
  preferredProvider: string;
  geminiModel: string;
  openaiModel: string;
  anthropicModel: string;
  groqVisionModel: string;
  openrouterModel: string;
  nvidiaVisionModel: string;
  keys: Record<BuiltInId, MaskedKeyState>;
  customProviders: CustomProviderSummary[];
  createdCustomId?: string;
  pingResult?: { ok: boolean; detail: string };
};

interface UnifiedProvider {
  id: string;
  name: string;
  shortName: string;
  isCustom: boolean;
  baseUrl: string;
  model: string;
  configured: boolean;
  masked: string | null;
  source: "database" | "env" | "none";
  keyPlaceholder: string;
  modelSuggestions: string[];
}

interface BuiltInSpec {
  id: BuiltInId;
  name: string;
  shortName: string;
  baseUrl: string;
  keyField:
    | "geminiApiKey"
    | "groqApiKey"
    | "openrouterApiKey"
    | "nvidiaApiKey"
    | "openaiApiKey"
    | "anthropicApiKey";
  modelField:
    | "geminiModel"
    | "groqVisionModel"
    | "openrouterModel"
    | "nvidiaVisionModel"
    | "openaiModel"
    | "anthropicModel";
  keyPlaceholder: string;
  defaultModel: string;
  modelSuggestions: string[];
}

const BUILTIN_SPECS: BuiltInSpec[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    shortName: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    keyField: "geminiApiKey",
    modelField: "geminiModel",
    keyPlaceholder: "AIza…",
    defaultModel: "gemini-2.5-flash",
    modelSuggestions: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"],
  },
  {
    id: "groq",
    name: "Groq",
    shortName: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    keyField: "groqApiKey",
    modelField: "groqVisionModel",
    keyPlaceholder: "gsk_…",
    defaultModel: "qwen/qwen3.8-27b",
    modelSuggestions: ["qwen/qwen3.8-27b", "meta-llama/llama-4-scout-17b-16e-instruct"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    shortName: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    keyField: "openrouterApiKey",
    modelField: "openrouterModel",
    keyPlaceholder: "sk-or-…",
    defaultModel: "openrouter/free",
    modelSuggestions: ["openrouter/free", "google/gemini-2.5-flash"],
  },
  {
    id: "nvidia",
    name: "NVIDIA NIM",
    shortName: "NVIDIA NIM",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    keyField: "nvidiaApiKey",
    modelField: "nvidiaVisionModel",
    keyPlaceholder: "nvapi-…",
    defaultModel: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    modelSuggestions: ["nvidia/nemotron-3.5-super-vl-120b-a12b"],
  },
  {
    id: "openai",
    name: "OpenAI",
    shortName: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    keyField: "openaiApiKey",
    modelField: "openaiModel",
    keyPlaceholder: "sk-…",
    defaultModel: "gpt-4o",
    modelSuggestions: ["gpt-4o", "gpt-4o-mini"],
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    shortName: "Claude",
    baseUrl: "https://api.anthropic.com/v1",
    keyField: "anthropicApiKey",
    modelField: "anthropicModel",
    keyPlaceholder: "sk-ant-…",
    defaultModel: "claude-sonnet-4-20250514",
    modelSuggestions: ["claude-sonnet-4-20250514", "claude-3-5-haiku-20241022"],
  },
];

type ConfirmAction =
  | { kind: "restart"; force: boolean; runningScans: number }
  | { kind: "clear_key"; provider: UnifiedProvider }
  | { kind: "delete_custom"; provider: UnifiedProvider };

function statusTone(status: ProviderQuotaItem["status"]): "chip-ok" | "chip-warn" | "chip-err" | "chip-muted" {
  if (status === "ok") return "chip-ok";
  if (status === "rate_limited") return "chip-warn";
  if (status === "error") return "chip-err";
  return "chip-muted";
}

export default function WorkerEngineView() {
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus | null>(null);
  const [workerStatusError, setWorkerStatusError] = useState<string | null>(null);
  const [workerBusy, setWorkerBusy] = useState(false);

  const [aiConfig, setAiConfig] = useState<AiConfigSummary | null>(null);
  const [aiQuota, setAiQuota] = useState<ProviderQuotaItem[] | null>(null);
  const [aiQuotaCheckedAt, setAiQuotaCheckedAt] = useState<string | null>(null);
  const [aiQuotaBusy, setAiQuotaBusy] = useState(false);

  // Master-detail state: inspect/edit selected provider OR add any new provider
  const [panelMode, setPanelMode] = useState<"edit" | "add">("edit");
  const [selectedId, setSelectedId] = useState<string>("gemini");

  // Edit form fields (synced when selected provider changes)
  const [editName, setEditName] = useState("");
  const [editBaseUrl, setEditBaseUrl] = useState("");
  const [editModel, setEditModel] = useState("");
  const [editApiKey, setEditApiKey] = useState("");
  const [showEditKey, setShowEditKey] = useState(false);

  // Add form fields
  const [addName, setAddName] = useState("");
  const [addBaseUrl, setAddBaseUrl] = useState("");
  const [addModel, setAddModel] = useState("");
  const [addApiKey, setAddApiKey] = useState("");
  const [showAddKey, setShowAddKey] = useState(false);

  const [savingTag, setSavingTag] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmAck, setConfirmAck] = useState(false);

  const [toast, setToast] = useState<{
    id: number;
    type: "ok" | "err";
    title: string;
    detail?: string;
  } | null>(null);

  useEffect(() => {
    if (!toast || toast.type !== "ok") return;
    const t = window.setTimeout(() => setToast(null), 5500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!confirmAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setConfirmAction(null);
        setConfirmAck(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmAction]);

  const loadAiConfig = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/ai-config", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as AiConfigSummary;
      setAiConfig(data);
    } catch {
      // non-fatal
    }
  }, []);

  const loadStatus = useCallback(async () => {
    setWorkerStatusError(null);
    try {
      const res = await fetch("/api/admin/worker", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as WorkerStatus & { error?: string };
      if (!res.ok) throw new Error(data.error || "Unable to read worker status");
      setWorkerStatus(data);
    } catch (error) {
      setWorkerStatusError(error instanceof Error ? error.message : "Unable to read worker status");
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    void loadAiConfig();
  }, [loadStatus, loadAiConfig]);

  // Build unified list of configured providers (built-in + custom)
  const providers = useMemo<UnifiedProvider[]>(() => {
    if (!aiConfig) return [];
    const list: UnifiedProvider[] = [];
    for (const spec of BUILTIN_SPECS) {
      const k = aiConfig.keys[spec.id];
      const modelVal = aiConfig[spec.modelField] || spec.defaultModel;
      if (k?.configured || aiConfig.preferredProvider === spec.id) {
        list.push({
          id: spec.id,
          name: spec.name,
          shortName: spec.shortName,
          isCustom: false,
          baseUrl: spec.baseUrl,
          model: modelVal,
          configured: Boolean(k?.configured),
          masked: k?.masked ?? null,
          source: k?.source ?? "none",
          keyPlaceholder: spec.keyPlaceholder,
          modelSuggestions: spec.modelSuggestions,
        });
      }
    }
    for (const cp of aiConfig.customProviders || []) {
      list.push({
        id: cp.id,
        name: cp.name,
        shortName: cp.name,
        isCustom: true,
        baseUrl: cp.baseUrl,
        model: cp.model,
        configured: cp.configured,
        masked: cp.masked,
        source: cp.source,
        keyPlaceholder: "Paste new API key",
        modelSuggestions: [],
      });
    }
    // Primary first
    const pref = aiConfig.preferredProvider;
    list.sort((a, b) => (a.id === pref ? -1 : b.id === pref ? 1 : 0));
    return list;
  }, [aiConfig]);

  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === selectedId) ?? providers[0] ?? null,
    [providers, selectedId],
  );

  // Sync edit form whenever selected provider changes
  useEffect(() => {
    if (!selectedProvider) return;
    setEditName(selectedProvider.name);
    setEditBaseUrl(selectedProvider.baseUrl);
    setEditModel(selectedProvider.model);
    setEditApiKey("");
    setShowEditKey(false);
  }, [selectedProvider]);

  const preferredProviderId = aiConfig?.preferredProvider || "gemini";
  const primaryProvider = providers.find((p) => p.id === preferredProviderId) ?? providers[0] ?? null;

  const fallbackOrderText = useMemo(() => {
    const active = providers.filter((p) => p.configured);
    if (active.length === 0) return "No keys configured";
    return active.map((p) => p.shortName).join(" → ");
  }, [providers]);

  const openAddMode = () => {
    setAddName("");
    setAddBaseUrl("");
    setAddModel("");
    setAddApiKey("");
    setShowAddKey(false);
    setPanelMode("add");
  };

  const postAiConfig = async (
    payload: Record<string, unknown>,
    tag: string,
    successTitle = "Saved",
    successDetail = "Worker applies updates automatically within 15 seconds.",
  ): Promise<AiConfigSummary | null> => {
    setSavingTag(tag);
    try {
      const res = await fetch("/api/admin/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as AiConfigSummary & { error?: string };
      if (!res.ok) throw new Error(data.error || "Request failed");
      setAiConfig(data);

      if (data.pingResult) {
        setToast({
          id: Date.now(),
          type: data.pingResult.ok ? "ok" : "err",
          title: data.pingResult.ok ? "Connection verified" : "Connection failed",
          detail: data.pingResult.detail,
        });
      } else {
        setToast({ id: Date.now(), type: "ok", title: successTitle, detail: successDetail });
      }
      return data;
    } catch (err) {
      setToast({
        id: Date.now(),
        type: "err",
        title: "Couldn’t update provider",
        detail: err instanceof Error ? err.message : "Update failed",
      });
      return null;
    } finally {
      setSavingTag(null);
    }
  };

  const handleSaveSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProvider) return;
    if (selectedProvider.isCustom) {
      await postAiConfig(
        {
          upsertCustomProvider: {
            id: selectedProvider.id,
            name: editName.trim(),
            baseUrl: editBaseUrl.trim(),
            model: editModel.trim(),
            apiKey: editApiKey.trim() || undefined,
          },
        },
        "save",
        `${editName.trim() || selectedProvider.name} updated`,
      );
      setEditApiKey("");
      return;
    }
    const spec = BUILTIN_SPECS.find((s) => s.id === selectedProvider.id);
    if (!spec) return;
    const payload: Record<string, unknown> = {
      [spec.modelField]: editModel.trim() || spec.defaultModel,
    };
    if (editApiKey.trim()) {
      payload[spec.keyField] = editApiKey.trim();
    }
    await postAiConfig(payload, "save", `${spec.name} updated`);
    setEditApiKey("");
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = addBaseUrl.trim();
    const model = addModel.trim();
    const key = addApiKey.trim();
    const name = addName.trim();
    if (!name || !url || !model || !key) return;

    // Route native non-OpenAI endpoints (Anthropic / Gemini) to their built-in adapters automatically
    const lowerUrl = url.toLowerCase();
    const nativeSpec = lowerUrl.includes("api.anthropic.com")
      ? BUILTIN_SPECS.find((s) => s.id === "anthropic")
      : lowerUrl.includes("generativelanguage.googleapis.com")
        ? BUILTIN_SPECS.find((s) => s.id === "gemini")
        : undefined;

    if (nativeSpec) {
      const updated = await postAiConfig(
        { [nativeSpec.keyField]: key, [nativeSpec.modelField]: model },
        "add",
        `${nativeSpec.name} added`,
      );
      if (updated) {
        setSelectedId(nativeSpec.id);
        setPanelMode("edit");
      }
      return;
    }

    const updated = await postAiConfig(
      { upsertCustomProvider: { name, baseUrl: url, model, apiKey: key } },
      "add",
      `${name} added`,
    );
    if (updated) {
      if (updated.createdCustomId) setSelectedId(updated.createdCustomId);
      setPanelMode("edit");
    }
  };

  const checkAllQuota = async () => {
    setAiQuotaBusy(true);
    try {
      const res = await fetch("/api/admin/ai-quota", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        checkedAt?: string;
        providers?: ProviderQuotaItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Unable to check live status");
      setAiQuota(data.providers || []);
      setAiQuotaCheckedAt(data.checkedAt || null);
      setToast({
        id: Date.now(),
        type: "ok",
        title: "Live status updated",
        detail: `Probed ${(data.providers || []).length} configured model endpoints.`,
      });
    } catch (error) {
      setToast({
        id: Date.now(),
        type: "err",
        title: "Status check failed",
        detail: error instanceof Error ? error.message : "Unable to probe providers",
      });
    } finally {
      setAiQuotaBusy(false);
    }
  };

  const executeRestart = async (force: boolean) => {
    setConfirmAction(null);
    setConfirmAck(false);
    setWorkerBusy(true);
    try {
      const res = await fetch("/api/admin/worker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; running?: number };
      if (res.status === 409 && !force) {
        setConfirmAck(false);
        setConfirmAction({ kind: "restart", force: true, runningScans: payload.running || 1 });
        return;
      }
      if (!res.ok) {
        setToast({
          id: Date.now(),
          type: "err",
          title: "Worker restart failed",
          detail: payload.error || "Unable to restart container",
        });
        return;
      }
      setToast({
        id: Date.now(),
        type: "ok",
        title: "Worker restarting",
        detail: "Playwright worker will be back online in about 30 seconds.",
      });
      void loadStatus();
    } catch {
      setToast({
        id: Date.now(),
        type: "err",
        title: "Worker restart failed",
        detail: "Network error reaching the server",
      });
    } finally {
      setWorkerBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setConfirmAck(false);
    if (action.kind === "restart") {
      await executeRestart(action.force);
    } else if (action.kind === "clear_key") {
      await postAiConfig(
        { clearKeys: [action.provider.id] },
        "clear",
        `${action.provider.name} saved key cleared`,
        "Falls back to server environment key if set.",
      );
    } else if (action.kind === "delete_custom") {
      const updated = await postAiConfig(
        { deleteCustomProviderId: action.provider.id },
        "delete",
        `${action.provider.name} removed`,
        "Provider removed from the fallback chain.",
      );
      if (updated) {
        setSelectedId(updated.preferredProvider || "gemini");
      }
    }
  };

  const canAddSubmit =
    addName.trim().length > 0 &&
    addBaseUrl.trim().length > 0 &&
    addModel.trim().length > 0 &&
    addApiKey.trim().length > 0;

  return (
    <div className="sc-dash-flow">
      {/* ================= BAND 1: CLEAN ENGINE RIBBON ================= */}
      <section className="sc-vitals-ribbon" aria-label="Engine summary">
        <div className="sc-context-head">
          <h2 className="sc-context-title">Capture engine</h2>
          <p className="sc-context-meta">
            Playwright worker and encrypted AI provider keys
          </p>
        </div>

        <div className="sc-vitals-strip cols-3">
          <div className="sc-vital-item">
            <span className="sc-vital-label">Worker</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num sc-vital-text">
                {workerBusy
                  ? "Restarting"
                  : workerStatus
                    ? workerStatus.running
                      ? "Running"
                      : "Stopped"
                    : workerStatusError
                      ? "Unavailable"
                      : "Checking"}
              </strong>
            </div>
            <span className="sc-vital-sub">{workerStatus?.container || "guidebook-gen-worker-1"}</span>
          </div>

          <div className="sc-vital-item">
            <span className="sc-vital-label">Primary AI</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num sc-vital-text">{primaryProvider?.name || "Google Gemini"}</strong>
            </div>
            <span className="sc-vital-sub">{primaryProvider?.model || "—"}</span>
          </div>

          <div className="sc-vital-item">
            <span className="sc-vital-label">Active providers</span>
            <div className="sc-vital-val-row">
              <strong className="sc-vital-num">{providers.filter((p) => p.configured).length}</strong>
              <span className="sc-vital-unit">ready</span>
            </div>
            <span className="sc-vital-sub">
              {aiQuotaCheckedAt
                ? `Probed ${new Date(aiQuotaCheckedAt).toLocaleTimeString()}`
                : "Encrypted AES-256-GCM"}
            </span>
          </div>
        </div>
      </section>

      {/* ================= BAND 2: COMPACT WORKER RUNTIME BAR ================= */}
      <section className="sc-worker-bar" aria-label="Worker runtime controls">
        <div className="sc-worker-bar-meta">
          <span className={`sc-status-chip ${workerStatus?.running ? "chip-ok" : "chip-muted"}`}>
            {workerStatus ? workerStatus.status : workerStatusError ? "Unavailable" : "Checking"}
          </span>
          <span className="sc-worker-bar-text">
            <strong>Fallback</strong> {fallbackOrderText}
          </span>
        </div>

        <div className="sc-worker-bar-actions">
          <button
            type="button"
            className="sc-pill-btn"
            disabled={aiQuotaBusy}
            onClick={() => void checkAllQuota()}
          >
            {aiQuotaBusy ? "Checking…" : aiQuota ? "Re-check all" : "Check live status"}
          </button>
          <button
            type="button"
            className="sc-pill-btn"
            disabled={workerBusy}
            onClick={() => void loadStatus()}
          >
            Refresh
          </button>
          <button
            type="button"
            className="sc-pill-btn is-danger"
            disabled={workerBusy}
            onClick={() => {
              setConfirmAck(false);
              setConfirmAction({ kind: "restart", force: false, runningScans: 0 });
            }}
          >
            {workerBusy ? "Restarting…" : "Restart worker"}
          </button>
          <button type="button" className="sc-bezel-cta" onClick={openAddMode}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M8 3.2v9.6M3.2 8h9.6" />
            </svg>
            <span>Add provider</span>
          </button>
        </div>
      </section>

      {/* ================= BAND 3: PROVIDER DECK (LEFT) + NOTCHED EDITOR (RIGHT) ================= */}
      <section className="sc-provider-split" aria-label="AI providers and editor">
        {/* LEFT: CONFIGURED PROVIDERS DECK */}
        <div className="sc-provider-deck">
          {providers.map((p) => {
            const isPrimary = p.id === preferredProviderId;
            const isSelected = panelMode === "edit" && selectedProvider?.id === p.id;
            const probes = (aiQuota || []).filter((q) => q.providerId === p.id);

            return (
              <button
                key={p.id}
                type="button"
                className={`sc-provider-card ${isSelected ? "is-selected" : ""}`}
                onClick={() => {
                  setSelectedId(p.id);
                  setPanelMode("edit");
                }}
              >
                <div className="sc-provider-card-top">
                  <div className="sc-provider-title-row">
                    <strong>{p.name}</strong>
                    {isPrimary && <span className="sc-you-tag">Primary</span>}
                    {p.isCustom && <span className="sc-role-chip">Custom</span>}
                  </div>
                  <span className="sc-pass-cue">{isSelected ? "Editing" : "Configure"} →</span>
                </div>

                <div className="sc-provider-meta">
                  <code className="sc-dev-code">{p.model}</code>
                  {p.masked && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="sc-dev-mask">{p.masked}</span>
                    </>
                  )}
                  {p.source !== "none" && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{p.source === "database" ? "Saved" : "Env"}</span>
                    </>
                  )}
                </div>

                {probes.length > 0 && (
                  <div className="sc-provider-card-probes">
                    {probes.map((q) => (
                      <div key={`${q.providerId}-${q.model}`} className="sc-provider-probe">
                        <code className="sc-dev-code">{q.model}</code>
                        <div className="sc-provider-probe-right">
                          <span className={`sc-status-chip ${statusTone(q.status)}`}>{q.detail}</span>
                          {typeof q.latencyMs === "number" && (
                            <span className="sc-lib-muted sc-tabular">{q.latencyMs} ms</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </button>
            );
          })}

        </div>

        {/* RIGHT: TOP-NOTCHED PORCELAIN PROVIDER EDITOR / ADD FORM */}
        <aside className="sc-passport-card sc-provider-inspector" aria-label="Provider configuration">
          <svg className="sc-hero-notch" viewBox="0 0 112 20" fill="none" aria-hidden="true">
            <path d="M0 0 H112 C90 0 82 20 56 20 C30 20 22 0 0 0 Z" fill="var(--sc-canvas)" />
          </svg>

          {panelMode === "add" ? (
            <div className="sc-passport-inner">
              <div className="sc-passport-head">
                <span className="sc-passport-label">Add provider</span>
                <button type="button" className="sc-quiet-link" onClick={() => setPanelMode("edit")}>
                  Cancel
                </button>
              </div>

              <form onSubmit={handleAddSubmit} className="sc-passport-form">
                <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="add-prov-name" className="sc-auth-label">Provider name</label>
                  <input
                    id="add-prov-name"
                    type="text"
                    className="sc-auth-input"
                    placeholder="e.g. OpenAI, DeepSeek, Ollama"
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                    required
                  />
                </div>

                <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="add-prov-url" className="sc-auth-label">Base URL</label>
                  <input
                    id="add-prov-url"
                    type="url"
                    className="sc-auth-input is-mono"
                    placeholder="https://api.openai.com/v1"
                    value={addBaseUrl}
                    onChange={(e) => setAddBaseUrl(e.target.value)}
                    required
                  />
                </div>

                <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="add-prov-model" className="sc-auth-label">Model ID</label>
                  <input
                    id="add-prov-model"
                    type="text"
                    className="sc-auth-input is-mono"
                    placeholder="e.g. gpt-4o, deepseek-chat"
                    value={addModel}
                    onChange={(e) => setAddModel(e.target.value)}
                    required
                  />
                </div>

                <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                  <div className="sc-auth-label-row">
                    <label htmlFor="add-prov-key" className="sc-auth-label">API key</label>
                    <button
                      type="button"
                      className="sc-inline-action is-muted"
                      onClick={() => setShowAddKey((v) => !v)}
                    >
                      {showAddKey ? "Hide" : "Show"}
                    </button>
                  </div>
                  <input
                    id="add-prov-key"
                    type={showAddKey ? "text" : "password"}
                    className="sc-auth-input"
                    placeholder="Paste API key"
                    value={addApiKey}
                    onChange={(e) => setAddApiKey(e.target.value)}
                    autoComplete="off"
                    required
                  />
                </div>

                <div className="sc-passport-foot">
                  <span className="sc-guard-note">Encrypted with AES-256-GCM</span>
                  <button
                    type="submit"
                    className="sc-bezel-cta"
                    disabled={!canAddSubmit || savingTag !== null}
                  >
                    {savingTag === "add" ? "Saving…" : "Save provider"}
                  </button>
                </div>
              </form>
            </div>
          ) : selectedProvider ? (
            <div className="sc-passport-inner">
              <div className="sc-passport-head">
                <div className="sc-provider-title-row">
                  <span className="sc-passport-label">{selectedProvider.name}</span>
                  {selectedProvider.id === preferredProviderId && <span className="sc-you-tag">Primary</span>}
                </div>
                {selectedProvider.configured && selectedProvider.id !== preferredProviderId && (
                  <button
                    type="button"
                    className="sc-quiet-link"
                    disabled={savingTag !== null}
                    onClick={() =>
                      void postAiConfig(
                        { preferredProvider: selectedProvider.id },
                        "primary",
                        `${selectedProvider.name} set as primary`,
                      )
                    }
                  >
                    Set as primary
                  </button>
                )}
              </div>

              <form onSubmit={handleSaveSelected} className="sc-passport-form">
                {selectedProvider.isCustom && (
                  <>
                    <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="edit-prov-name" className="sc-auth-label">Provider name</label>
                      <input
                        id="edit-prov-name"
                        type="text"
                        className="sc-auth-input"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        required
                      />
                    </div>

                    <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="edit-prov-url" className="sc-auth-label">Base URL</label>
                      <input
                        id="edit-prov-url"
                        type="url"
                        className="sc-auth-input is-mono"
                        value={editBaseUrl}
                        onChange={(e) => setEditBaseUrl(e.target.value)}
                        required
                      />
                    </div>
                  </>
                )}

                <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                  <div className="sc-auth-label-row">
                    <label htmlFor="edit-prov-key" className="sc-auth-label">API key</label>
                    <button
                      type="button"
                      className="sc-inline-action is-muted"
                      onClick={() => setShowEditKey((v) => !v)}
                    >
                      {showEditKey ? "Hide" : "Show"}
                    </button>
                  </div>
                  <input
                    id="edit-prov-key"
                    type={showEditKey ? "text" : "password"}
                    className="sc-auth-input"
                    placeholder={
                      selectedProvider.masked
                        ? `Current: ${selectedProvider.masked} — paste to replace`
                        : selectedProvider.keyPlaceholder
                    }
                    value={editApiKey}
                    onChange={(e) => setEditApiKey(e.target.value)}
                    autoComplete="off"
                  />
                  <span className="sc-auth-micro">
                    {selectedProvider.masked
                      ? `Stored key: ${selectedProvider.masked} (${selectedProvider.source === "database" ? "Saved in database" : "From server .env"}). Leave blank to keep.`
                      : "No key configured yet."}
                  </span>
                </div>

                <div className="sc-auth-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="edit-prov-model" className="sc-auth-label">Model ID</label>
                  <input
                    id="edit-prov-model"
                    type="text"
                    className="sc-auth-input is-mono"
                    value={editModel}
                    onChange={(e) => setEditModel(e.target.value)}
                    required
                  />
                  {selectedProvider.modelSuggestions.length > 0 && (
                    <div className="sc-model-chips">
                      {selectedProvider.modelSuggestions.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`sc-model-chip ${editModel === m ? "active" : ""}`}
                          onClick={() => setEditModel(m)}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="sc-passport-foot">
                  <div className="sc-passport-actions">
                    <button
                      type="button"
                      className="sc-pill-btn"
                      disabled={savingTag !== null || !selectedProvider.configured}
                      onClick={() =>
                        void postAiConfig({ testProviderId: selectedProvider.id }, "test")
                      }
                    >
                      {savingTag === "test" ? "Testing…" : "Test"}
                    </button>

                    {selectedProvider.isCustom ? (
                      <button
                        type="button"
                        className="sc-pill-btn is-danger"
                        disabled={savingTag !== null}
                        onClick={() => {
                          setConfirmAck(false);
                          setConfirmAction({ kind: "delete_custom", provider: selectedProvider });
                        }}
                      >
                        Remove
                      </button>
                    ) : (
                      selectedProvider.source === "database" && (
                        <button
                          type="button"
                          className="sc-pill-btn is-danger"
                          disabled={savingTag !== null}
                          onClick={() => {
                            setConfirmAck(false);
                            setConfirmAction({ kind: "clear_key", provider: selectedProvider });
                          }}
                        >
                          Clear key
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="submit"
                    className="sc-bezel-cta"
                    disabled={savingTag !== null}
                  >
                    {savingTag === "save" ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="sc-passport-inner">
              <span className="sc-passport-label">AI providers</span>
              <p className="sc-guard-note">Select a provider or click Add provider to configure an API key.</p>
            </div>
          )}
        </aside>
      </section>

      {/* FLOATING FROSTED PORCELAIN TOAST */}
      {toast && (
        <div
          key={toast.id}
          className={`sc-team-notice ${toast.type === "err" ? "is-err" : "is-ok"}`}
          role={toast.type === "err" ? "alert" : "status"}
          aria-live="polite"
        >
          <span className="sc-notice-badge" aria-hidden="true">
            {toast.type === "err" ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v4" />
                <path d="M12 16h.01" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            )}
          </span>
          <div className="sc-notice-body">
            <strong className="sc-notice-title">{toast.title}</strong>
            {toast.detail && <span className="sc-notice-detail">{toast.detail}</span>}
          </div>
          <button
            type="button"
            className="sc-notice-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss notice"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
          {toast.type === "ok" && <span className="sc-notice-timer" aria-hidden="true" />}
        </div>
      )}

      {/* CONFIRMATION POPUP (WORKER RESTART / CLEAR KEY / REMOVE PROVIDER) */}
      {confirmAction && (
        <div
          className="sc-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setConfirmAction(null);
              setConfirmAck(false);
            }
          }}
        >
          <div
            className="sc-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="worker-confirm-title"
            aria-describedby="worker-confirm-desc"
          >
            <div className="sc-confirm-head">
              <span className="sc-confirm-badge is-danger" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
              </span>
              <div className="sc-confirm-head-copy">
                <h3 id="worker-confirm-title">
                  {confirmAction.kind === "restart"
                    ? confirmAction.force
                      ? `Interrupt ${confirmAction.runningScans} active capture${confirmAction.runningScans === 1 ? "" : "s"}?`
                      : "Restart capture worker?"
                    : confirmAction.kind === "clear_key"
                      ? `Clear saved ${confirmAction.provider.name} key?`
                      : `Remove ${confirmAction.provider.name}?`}
                </h3>
                <p id="worker-confirm-desc">
                  {confirmAction.kind === "restart"
                    ? confirmAction.force
                      ? "Force-restarting stops running Playwright captures immediately. Only continue if the worker is wedged."
                      : "Re-initializes the Playwright browser pool (about 30 seconds). Key updates apply automatically without restarting."
                    : confirmAction.kind === "clear_key"
                      ? "Removes the encrypted database key. If a server .env key exists it will fall back to that; otherwise this provider becomes inactive."
                      : "Permanently deletes this custom provider and its encrypted API key from the fallback chain."}
                </p>
              </div>
            </div>

            {(confirmAction.kind === "delete_custom" || (confirmAction.kind === "restart" && confirmAction.force)) && (
              <label className="sc-confirm-check">
                <input
                  type="checkbox"
                  checked={confirmAck}
                  onChange={(e) => setConfirmAck(e.target.checked)}
                />
                <span>
                  {confirmAction.kind === "delete_custom"
                    ? `I confirm removing ${confirmAction.provider.name}`
                    : "I understand active captures will be interrupted"}
                </span>
              </label>
            )}

            <div className="sc-confirm-actions">
              <button
                type="button"
                className="sc-pill-btn"
                onClick={() => {
                  setConfirmAction(null);
                  setConfirmAck(false);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="sc-bezel-cta"
                disabled={
                  (confirmAction.kind === "delete_custom" || (confirmAction.kind === "restart" && confirmAction.force)) &&
                  !confirmAck
                }
                onClick={() => void handleConfirm()}
              >
                {confirmAction.kind === "restart"
                  ? confirmAction.force
                    ? "Force restart"
                    : "Restart worker"
                  : confirmAction.kind === "clear_key"
                    ? "Clear key"
                    : "Remove provider"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
