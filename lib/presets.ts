/**
 * Server-only registry for the quick-start target sites.
 *
 * Preset passwords must never reach the browser: the client receives metadata
 * only (`GET /api/presets`) and scan creation resolves credentials here from
 * the server environment. Importing this module from a client component would
 * silently bundle the registry, so it fails loudly instead.
 */
if (typeof window !== "undefined") {
  throw new Error("lib/presets.ts is server-only and must not be imported by client code");
}

export interface PresetDefinition {
  id: string;
  name: string;
  description: string;
  siteUrl: string;
  username: string;
  prompt: string;
  badge: string;
  /** Environment variable that holds this preset's WordPress password. */
  passwordEnv: string;
}

export interface PublicPreset {
  id: string;
  name: string;
  description: string;
  siteUrl: string;
  prompt: string;
  badge: string;
  /** False when the password environment variable is missing or empty. */
  available: boolean;
}

const PRESETS: PresetDefinition[] = [
  {
    id: "gx6",
    name: "GX Six",
    description: "WordPress Core & Elementor Pro",
    siteUrl: "https://gx.six.my/wp-admin",
    username: "admin@gx",
    prompt:
      "Generate a comprehensive customer manual for managing GX Six: covering logging in, editing pages with Elementor, media library uploads, and content management.",
    badge: "🌟 Recommended",
    passwordEnv: "PRESET_GX6_PASSWORD",
  },
  {
    id: "earthen",
    name: "Earthen Chem",
    description: "WordPress Core & Elementor Catalog",
    siteUrl: "https://earthenchem.six.my/wp-admin",
    username: "admin@earthenchem",
    prompt:
      "Generate a comprehensive customer manual for managing Earthen Chem: covering logging in, product catalogs, editing pages with Elementor, and media uploads.",
    badge: "🧪 Production Site",
    passwordEnv: "PRESET_EARTHEN_PASSWORD",
  },
  {
    id: "equip",
    name: "Equip Materials",
    description: "WordPress & Elementor Equipment Catalog",
    siteUrl: "https://equipmaterials.six.my/wp-admin",
    username: "admin@equipmaterials",
    prompt:
      "Generate a comprehensive customer manual for managing Equip Materials: covering logging in, editing pages with Elementor, product catalog maintenance, and media uploads.",
    badge: "🏗️ Equipment Catalog",
    passwordEnv: "PRESET_EQUIP_PASSWORD",
  },
  {
    id: "maaa",
    name: "MAAA",
    description: "WordPress & Elementor Client Site",
    siteUrl: "https://maaa.six.my/wp-admin",
    username: "admin@maaa",
    prompt:
      "Generate a comprehensive customer manual for managing MAAA: covering logging in, editing pages with Elementor, media library uploads, and content management.",
    badge: "🏢 Client Site",
    passwordEnv: "PRESET_MAAA_PASSWORD",
  },
];

function presetPassword(preset: PresetDefinition): string | undefined {
  const value = process.env[preset.passwordEnv]?.trim();
  return value ? value : undefined;
}

/**
 * Preset metadata safe to send to an authenticated browser. Never includes the
 * username or password.
 */
export function listPublicPresets(): PublicPreset[] {
  return PRESETS.map((preset) => ({
    id: preset.id,
    name: preset.name,
    description: preset.description,
    siteUrl: preset.siteUrl,
    prompt: preset.prompt,
    badge: preset.badge,
    available: Boolean(presetPassword(preset)),
  }));
}

export type PresetResolution =
  | { ok: true; preset: PresetDefinition; password: string }
  | { ok: false; reason: "unknown" | "unconfigured" };

/**
 * Resolves a client-supplied preset id into trusted credentials.
 *
 * The returned site URL is the registry value, never a client-supplied URL:
 * allowing the caller to pair a preset with an arbitrary URL would post the
 * stored WordPress credentials to that host.
 */
export function resolvePreset(id: string | undefined): PresetResolution {
  const normalized = id?.trim().toLowerCase();
  if (!normalized) return { ok: false, reason: "unknown" };
  const preset = PRESETS.find((entry) => entry.id === normalized);
  if (!preset) return { ok: false, reason: "unknown" };
  const password = presetPassword(preset);
  if (!password) return { ok: false, reason: "unconfigured" };
  return { ok: true, preset, password };
}
