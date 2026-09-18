import http from "node:http";
import https from "node:https";
import net from "node:net";
import { canonicalizeUrl, redactUrl, resolvePublicHttpUrl } from "./security";

export interface LinkValidationResult {
  statusCode?: number;
  ok: boolean;
  redirectChain: string[];
  error?: string;
}

interface MinimalResponse {
  status: number;
  location?: string;
}

async function requestOnce(
  url: URL,
  pinnedAddress: string,
  method: "HEAD" | "GET",
  signal: AbortSignal,
): Promise<MinimalResponse> {
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(url, {
      method,
      signal,
      headers: method === "GET"
        ? { Range: "bytes=0-0", "User-Agent": "GuidebookEvidenceBot/1.0" }
        : { "User-Agent": "GuidebookEvidenceBot/1.0" },
      lookup: (_hostname, _options, callback) => {
        callback(null, pinnedAddress, net.isIP(pinnedAddress) as 4 | 6);
      },
    }, (response) => {
      response.resume();
      const location = Array.isArray(response.headers.location) ? response.headers.location[0] : response.headers.location;
      resolve({ status: response.statusCode || 0, location });
    });
    request.on("error", reject);
    request.end();
  });
}

export async function validateExternalLink(input: string): Promise<LinkValidationResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  const redirects: string[] = [];

  try {
    let resolved = await resolvePublicHttpUrl(input);
    let current = resolved.url;
    for (let index = 0; index < 8; index += 1) {
      let response = await requestOnce(current, resolved.addresses[0], "HEAD", controller.signal);
      if (response.status === 405 || response.status === 501) {
        response = await requestOnce(current, resolved.addresses[0], "GET", controller.signal);
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.location;
        if (!location) return { statusCode: response.status, ok: false, redirectChain: redirects, error: "Redirect has no Location header" };
        resolved = await resolvePublicHttpUrl(new URL(location, current));
        current = resolved.url;
        redirects.push(redactUrl(current.toString()));
        continue;
      }

      return {
        statusCode: response.status,
        ok: response.status >= 200 && response.status < 400,
        redirectChain: redirects,
      };
    }
    return { ok: false, redirectChain: redirects, error: "Too many redirects" };
  } catch (error) {
    return {
      ok: false,
      redirectChain: redirects,
      error: error instanceof Error ? error.message : "Link validation failed",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function externalLinkKey(url: string): string {
  return canonicalizeUrl(url);
}
