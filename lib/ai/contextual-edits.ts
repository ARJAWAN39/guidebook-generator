import { callLlm, detectLlmConfig, extractJson, syncRuntimeAiEnv } from "./provider";

export interface ContextualDemoValues {
  headline: string;
  buttonLabel: string;
  buttonUrl: string;
}

const demoCache = new Map<string, ContextualDemoValues>();

/**
 * Produces unmistakable replacement demo values for Chapters 8 and 10:
 * - Chapter 8 (`headline`): Always uses an unmistakably different demo phrase ("DEMO HEADLINE"
 *   or "Demo Headline" matching the original headline's case — ERR-003 guard) so designers and
 *   clients immediately see the before/after change between 8.1 and 8.2, before restoring the
 *   exact original headline after 8.3.
 * - Chapter 10 (`buttonLabel` & `buttonUrl`): Generates a concise, length-matched CTA label
 *   (preventing button line-wrap) and a real internal same-domain URL.
 */
export async function resolveContextualDemoValues(options: {
  siteUrl: string;
  originalHeadline?: string;
  originalButtonLabel?: string;
  candidateInternalUrls?: string[];
}): Promise<ContextualDemoValues> {
  const cleanOrigin = (options.siteUrl || "https://example.com")
    .replace(/\/+$/, "")
    .replace(/\/wp-admin(?:\/.*)?$/i, "");
  let domain = "website";
  try {
    domain = new URL(cleanOrigin).hostname.replace(/^www\./i, "");
  } catch {
    // keep fallback
  }

  const origHead = (options.originalHeadline || "").replace(/\s+/g, " ").trim();
  const origBtn = (options.originalButtonLabel || "").replace(/\s+/g, " ").trim();
  const unmistakableHeadline = buildUnmistakableDemoHeadline(origHead);

  const cacheKey = `${domain}|${origHead.slice(0, 60)}|${origBtn.slice(0, 30)}`;
  const hit = demoCache.get(cacheKey);
  if (hit) return hit;

  const validInternal = (options.candidateInternalUrls || []).find((u) => {
    try {
      const parsed = new URL(u, cleanOrigin);
      return (
        parsed.origin === new URL(cleanOrigin).origin &&
        !parsed.pathname.includes("/wp-admin") &&
        !parsed.pathname.includes("/wp-login") &&
        parsed.pathname !== "/"
      );
    } catch {
      return false;
    }
  });
  const defaultUrl = validInternal
    ? new URL(validInternal, cleanOrigin).toString()
    : `${cleanOrigin}/#contact`;

  const fallbackButtonLabel = pickLengthMatchedCta(origBtn);

  await syncRuntimeAiEnv();
  const cfg = detectLlmConfig();
  if (!cfg?.apiKey || process.env.NODE_ENV === "test" || !origBtn) {
    const result: ContextualDemoValues = {
      headline: unmistakableHeadline,
      buttonLabel: fallbackButtonLabel,
      buttonUrl: defaultUrl,
    };
    demoCache.set(cacheKey, result);
    return result;
  }

  const maxBtnChars = Math.max(10, Math.min(18, (origBtn.length || 12) + 2));

  try {
    const response = await callLlm(
      [
        {
          role: "system",
          content:
            "You generate a concise replacement CTA button label for a WordPress user manual. Match the original case style and strict character limit so compact pill buttons never wrap. Return JSON only.",
        },
        {
          role: "user",
          content: `Website domain: ${domain}
Current CTA button label: "${origBtn}"
Generate "buttonLabel": A clear CTA label DIFFERENT from "${origBtn}", strictly <= ${maxBtnChars} characters and 2-3 short words.
Return JSON: {"buttonLabel": "..."}`,
        },
      ],
      { jsonMode: true, temperature: 0.2, maxTokens: 120 },
    );

    const parsed = extractJson<{ buttonLabel?: string }>(response);
    const candidateBtn = (parsed?.buttonLabel || "").replace(/\s+/g, " ").trim();
    const safeButton =
      candidateBtn.length >= 4 &&
      candidateBtn.length <= maxBtnChars &&
      candidateBtn.toLowerCase() !== origBtn.toLowerCase()
        ? candidateBtn
        : fallbackButtonLabel;

    const result: ContextualDemoValues = {
      headline: unmistakableHeadline,
      buttonLabel: safeButton,
      buttonUrl: defaultUrl,
    };
    demoCache.set(cacheKey, result);
    return result;
  } catch (err) {
    process.stdout.write(
      `[contextual-edits] button LLM fallback (${err instanceof Error ? err.message.slice(0, 120) : String(err)})\n`,
    );
    const fallback: ContextualDemoValues = {
      headline: unmistakableHeadline,
      buttonLabel: fallbackButtonLabel,
      buttonUrl: defaultUrl,
    };
    demoCache.set(cacheKey, fallback);
    return fallback;
  }
}

export function buildUnmistakableDemoHeadline(orig: string): string {
  const clean = orig.replace(/\s*\|\s*$/, "").trim();
  const isAllCaps = clean.length > 0 && clean === clean.toUpperCase() && /[A-Z]/.test(clean);
  if (/^demo headline$/i.test(clean)) {
    return isAllCaps ? "NEW HERO HEADLINE" : "New Hero Headline";
  }
  return isAllCaps ? "DEMO HEADLINE" : "Demo Headline";
}

function pickLengthMatchedCta(orig: string): string {
  const low = orig.toLowerCase().trim();
  const maxLen = Math.max(10, (orig.length || 12) + 2);
  const candidates = ["Learn More", "Contact Us", "Get in Touch", "Explore Now", "View Details"];
  for (const c of candidates) {
    if (c.toLowerCase() !== low && c.length <= maxLen) {
      if (orig && orig === orig.toUpperCase() && /[A-Z]/.test(orig)) {
        return c.toUpperCase();
      }
      return c;
    }
  }
  return low === "learn more" ? "Contact Us" : "Learn More";
}
