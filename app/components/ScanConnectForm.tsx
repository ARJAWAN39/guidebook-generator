"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { GuideAddon, GuideProfile } from "@/lib/scans/types";

interface ScanConnectFormProps {
  scanCount: number;
}

const OPTIONAL_CHAPTERS: Array<{ id: GuideAddon; label: string; hint: string }> = [
  { id: "blog", label: "Blog", hint: "Posts, categories & news" },
  { id: "menus", label: "Menus", hint: "Edit navigation links" },
  { id: "users", label: "Users", hint: "Add & manage staff accounts" },
  { id: "elementor_advanced", label: "Advanced Elementor", hint: "Sections, navigator & responsive" },
];

export default function ScanConnectForm({ scanCount }: ScanConnectFormProps) {
  const router = useRouter();
  const [siteUrl, setSiteUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [guideProfile, setGuideProfile] = useState<GuideProfile>("informative");
  const [guideAddons, setGuideAddons] = useState<GuideAddon[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAddon = (addon: GuideAddon) => {
    setGuideAddons((prev) =>
      prev.includes(addon) ? prev.filter((item) => item !== addon) : [...prev, addon],
    );
  };

  useEffect(() => {
    try {
      const prefill = window.sessionStorage.getItem("guidebook-prefill-url");
      if (prefill) {
        setSiteUrl(prefill);
        window.sessionStorage.removeItem("guidebook-prefill-url");
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const startScan = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const resolvedSiteUrl = String(formData.get("siteUrl") ?? siteUrl).trim();
    const resolvedUsername = String(formData.get("username") ?? username).trim();
    const resolvedPassword = String(formData.get("password") ?? password);

    if (!resolvedSiteUrl || !resolvedUsername || !resolvedPassword) {
      setError("Please enter your WordPress Admin URL, username, and password.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteUrl: resolvedSiteUrl,
          username: resolvedUsername,
          password: resolvedPassword,
          guideProfile,
          guideAddons,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; scanId?: string };

      if (response.status === 401) {
        router.replace("/login?next=/scan");
        router.refresh();
        return;
      }
      if (!response.ok || !data.scanId) {
        throw new Error(data.error || "Unable to start capture");
      }

      window.sessionStorage.removeItem("guidebook-active-scan");
      router.push(`/scans/${data.scanId}/monitor`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to start capture");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="scan-stage" aria-labelledby="scan-stage-title">
      <div className="scan-stage-inner">
        <div className="scan-topbar">
          <span className="scan-eyebrow">WordPress Guidebook</span>
          <Link href="/guidebooks" className="scan-library-pill">
            <span>
              {scanCount} guidebook{scanCount === 1 ? "" : "s"}
            </span>
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.5 8h9m0 0L8.75 4.25M12.5 8l-3.75 3.75"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
        </div>

        <header className="scan-hero-head">
          <h1 id="scan-stage-title">Connect a WordPress site</h1>
          <p>Enter your admin address and credentials to capture a clean visual guidebook.</p>
        </header>

        <form className="scan-card" onSubmit={startScan}>
          <div className="scan-field">
            <label className="scan-label" htmlFor="site-url">
              Admin URL
            </label>
            <div className="scan-input-wrap">
              <span className="scan-input-icon" aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
                  <path
                    d="M2.8 10h14.4M10 2.5c2 2.1 3.1 4.7 3.1 7.5S12 15.4 10 17.5c-2-2.1-3.1-4.7-3.1-7.5S8 4.6 10 2.5Z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                </svg>
              </span>
              <input
                id="site-url"
                name="siteUrl"
                className="scan-input"
                type="url"
                value={siteUrl}
                onChange={(event) => setSiteUrl(event.target.value)}
                placeholder="https://yoursite.com/wp-admin"
                required
              />
            </div>
          </div>

          <div className="scan-cred-row">
            <div className="scan-field">
              <label className="scan-label" htmlFor="wp-username">
                Username
              </label>
              <div className="scan-input-wrap">
                <span className="scan-input-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none">
                    <circle cx="10" cy="6.8" r="3.2" stroke="currentColor" strokeWidth="1.5" />
                    <path
                      d="M4.2 16.5c.8-2.9 3-4.5 5.8-4.5s5 1.6 5.8 4.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <input
                  id="wp-username"
                  name="username"
                  className="scan-input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="Admin username"
                  autoComplete="username"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  required
                />
              </div>
            </div>

            <div className="scan-field">
              <label className="scan-label" htmlFor="wp-password">
                Password
              </label>
              <div className="scan-input-wrap">
                <span className="scan-input-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none">
                    <rect x="4" y="9" width="12" height="8" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
                    <path
                      d="M7 9V6.8a3 3 0 0 1 6 0V9"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <input
                  id="wp-password"
                  name="password"
                  className="scan-input scan-input-has-toggle"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Admin password"
                  autoComplete="current-password"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  required
                />
                <button
                  type="button"
                  className="scan-password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="M3 3l14 14M8.5 8.6a2.2 2.2 0 0 0 2.9 2.9M6.2 6.4C4.5 7.4 3.3 8.8 2.6 10c1.4 2.6 4.2 4.5 7.4 4.5 1.3 0 2.5-.3 3.6-.8M9.9 5.5c3.2 0 6 1.9 7.5 4.5-.5.9-1.2 1.8-2 2.5"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="M2.5 10c1.5-2.7 4.3-4.5 7.5-4.5s6 1.8 7.5 4.5c-1.5 2.7-4.3 4.5-7.5 4.5S4 12.7 2.5 10Z"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                      <circle cx="10" cy="10" r="2.3" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="scan-scope-section">
            <div className="scan-scope-block">
              <span className="scan-label">Website type</span>

              <div className="scan-profile-grid" role="radiogroup" aria-label="Website type">
                <button
                  type="button"
                  role="radio"
                  aria-checked={guideProfile === "informative"}
                  className={`scan-profile-option${guideProfile === "informative" ? " is-selected" : ""}`}
                  onClick={() => setGuideProfile("informative")}
                >
                  <div className="scan-profile-top">
                    <span className="scan-profile-icon" aria-hidden="true">
                      <svg viewBox="0 0 20 20" fill="none">
                        <rect x="3" y="4" width="14" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M3 8h14" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                    </span>
                    <span className="scan-profile-radio" aria-hidden="true" />
                  </div>
                  <span className="scan-profile-title">Business</span>
                  <span className="scan-profile-desc">Pages, media &amp; enquiries</span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={guideProfile === "ecommerce"}
                  className={`scan-profile-option${guideProfile === "ecommerce" ? " is-selected" : ""}`}
                  onClick={() => setGuideProfile("ecommerce")}
                >
                  <div className="scan-profile-top">
                    <span className="scan-profile-icon" aria-hidden="true">
                      <svg viewBox="0 0 20 20" fill="none">
                        <path
                          d="M5 7.5h10l-.8 8.2a2 2 0 0 1-2 1.8H7.8a2 2 0 0 1-2-1.8L5 7.5Z"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M7.5 7.5V6a2.5 2.5 0 0 1 5 0v1.5"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                    <span className="scan-profile-radio" aria-hidden="true" />
                  </div>
                  <span className="scan-profile-title">E-Commerce</span>
                  <span className="scan-profile-desc">Products, orders &amp; coupons</span>
                </button>
              </div>
            </div>

            <div className="scan-scope-block">
              <div className="scan-addons-head">
                <span className="scan-label">Add chapters</span>
                <span className="scan-addons-opt">Optional</span>
              </div>

              <div className="scan-addons-pills" role="group" aria-label="Optional chapters">
                {OPTIONAL_CHAPTERS.map((item) => {
                  const active = guideAddons.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      className={`scan-addon-pill${active ? " is-active" : ""}`}
                      onClick={() => toggleAddon(item.id)}
                      title={item.hint}
                    >
                      <span className="scan-addon-pill-icon" aria-hidden="true">
                        {active ? (
                          <svg viewBox="0 0 16 16" fill="none">
                            <path
                              d="m3.5 8.5 3 3 6-6.5"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        ) : (
                          <svg viewBox="0 0 16 16" fill="none">
                            <path
                              d="M8 3.5v9M3.5 8h9"
                              stroke="currentColor"
                              strokeWidth="1.7"
                              strokeLinecap="round"
                            />
                          </svg>
                        )}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {error && (
            <div className="scan-error" role="alert">
              {error}
            </div>
          )}

          <div className="scan-footer">
            <span className="scan-trust-note">
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 1.8 3.2 3.7v3.8c0 3.1 2 5.7 4.8 6.7 2.8-1 4.8-3.6 4.8-6.7V3.7L8 1.8Z"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
                <path
                  d="m6 8.1 1.4 1.4L10.3 6.6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Read-only capture
            </span>

            <button className="scan-cta" type="submit" disabled={submitting}>
              <span className="scan-cta-sheen" aria-hidden="true" />
              <span className="scan-cta-label">
                {submitting ? "Starting capture…" : "Start capture"}
              </span>
              <span className="scan-cta-arrow" aria-hidden="true">
                <svg viewBox="0 0 16 16" fill="none">
                  <path
                    d="M3.5 8h9m0 0L8.75 4.25M12.5 8l-3.75 3.75"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
