import https from "node:https";
import net from "node:net";
import { resolvePublicHttpUrl } from "./security";

interface WordPressType {
  slug?: string;
  name?: string;
  rest_base?: string;
}

interface DiscoveryResult {
  available: boolean;
  siteName?: string;
  namespaces: string[];
  components: string[];
  postTypes: Array<{ slug: string; name: string; restBase?: string }>;
}

async function requestJson(input: URL): Promise<unknown> {
  let current = input;
  for (let redirectCount = 0; redirectCount < 5; redirectCount += 1) {
    const resolved = await resolvePublicHttpUrl(current);
    if (resolved.url.protocol !== "https:") throw new Error("WordPress REST discovery cannot downgrade from HTTPS");
    const address = resolved.addresses[0];
    const response = await new Promise<{ status: number; location?: string; body: string }>((resolve, reject) => {
      const request = https.request(resolved.url, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "GuidebookEvidenceBot/1.0" },
        lookup: (_hostname, _options, callback) => callback(null, address, net.isIP(address) as 4 | 6),
        timeout: 15_000,
      }, (incoming) => {
        let size = 0;
        const chunks: Buffer[] = [];
        incoming.on("data", (chunk: Buffer) => {
          size += chunk.byteLength;
          if (size > 5_000_000) {
            request.destroy(new Error("WordPress REST response exceeded 5 MB"));
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        incoming.on("end", () => resolve({
          status: incoming.statusCode || 0,
          location: Array.isArray(incoming.headers.location) ? incoming.headers.location[0] : incoming.headers.location,
          body: Buffer.concat(chunks).toString("utf8"),
        }));
      });
      request.on("timeout", () => request.destroy(new Error("WordPress REST discovery timed out")));
      request.on("error", reject);
      request.end();
    });

    if (response.status >= 300 && response.status < 400 && response.location) {
      current = new URL(response.location, current);
      continue;
    }
    if (response.status < 200 || response.status >= 300) throw new Error(`WordPress REST API returned HTTP ${response.status}`);
    return JSON.parse(response.body);
  }
  throw new Error("WordPress REST API redirected too many times");
}

export async function discoverWordPressApi(siteBaseUrl: string): Promise<DiscoveryResult> {
  const apiRoot = new URL("wp-json/", siteBaseUrl);
  try {
    const index = await requestJson(apiRoot) as { name?: string; namespaces?: unknown };
    const namespaces = Array.isArray(index.namespaces)
      ? index.namespaces.filter((item): item is string => typeof item === "string")
      : [];
    let types: Record<string, WordPressType> = {};
    try {
      types = await requestJson(new URL("wp-json/wp/v2/types?context=view", siteBaseUrl)) as Record<string, WordPressType>;
    } catch {
      types = {};
    }

    const components = new Set<string>();
    if (namespaces.some((namespace) => namespace.startsWith("wc/") || namespace.startsWith("wc-"))) components.add("WooCommerce");
    if (namespaces.some((namespace) => namespace.toLowerCase().includes("elementor"))) components.add("Elementor");
    if (namespaces.some((namespace) => namespace.toLowerCase().startsWith("acf/"))) components.add("Advanced Custom Fields");

    const postTypes = Object.values(types).flatMap((type) => {
      if (!type.slug || !type.name) return [];
      return [{ slug: type.slug, name: type.name, restBase: type.rest_base }];
    });
    const coreTypes = new Set(["post", "page", "attachment", "product", "nav_menu_item", "wp_block", "wp_template", "wp_template_part"]);
    for (const type of postTypes) {
      if (!coreTypes.has(type.slug)) components.add(`Custom Post Type: ${type.slug}`);
    }

    return { available: true, siteName: index.name, namespaces, components: [...components], postTypes };
  } catch {
    return { available: false, namespaces: [], components: [], postTypes: [] };
  }
}

export function discoveryAdminSeeds(adminUrl: string, postTypes: DiscoveryResult["postTypes"]): string[] {
  const seeds = new Set<string>([
    new URL("edit.php", adminUrl).toString(),
    new URL("edit.php?post_type=page", adminUrl).toString(),
    new URL("upload.php", adminUrl).toString(),
    new URL("users.php", adminUrl).toString(),
    new URL("edit-comments.php", adminUrl).toString(),
    new URL("themes.php", adminUrl).toString(),
    new URL("options-general.php", adminUrl).toString(),
  ]);
  for (const type of postTypes) {
    if (type.slug === "post" || type.slug === "page" || type.slug === "attachment") continue;
    seeds.add(new URL(`edit.php?post_type=${encodeURIComponent(type.slug)}`, adminUrl).toString());
  }
  return [...seeds];
}
