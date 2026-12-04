import { describe, expect, it } from "vitest";
import { diagnoseAuthFailure } from "./authenticate";
import { isAllowedPreAuthPost, isSafeAjaxPostBody } from "./browser-guards";

describe("diagnoseAuthFailure", () => {
  it("identifies Imunify360 / WebShield interstitial challenges clearly", () => {
    const message = diagnoseAuthFailure({
      finalUrl: "https://mmssg.multicoasia.com/wp-admin/",
      title: "One moment, please...",
      bodyText: "Your request is being verified...",
    });
    expect(message).toMatch(/anti-bot firewall/i);
    expect(message).toMatch(/allowlist the scanner server ip/i);
  });

  it("identifies Loading splash interstitials before WordPress login", () => {
    const message = diagnoseAuthFailure({
      finalUrl: "https://www.mmssg.multicoasia.com/wp-admin/",
      title: "Loading https://www.mmssg.multicoasia.com/wp-admin/",
    });
    expect(message).toMatch(/anti-bot firewall/i);
  });

  it("returns explicit WordPress #login_error text when present", () => {
    const message = diagnoseAuthFailure({
      finalUrl: "https://example.com/wp-login.php",
      title: "Log In",
      loginErrorText: "Error: The password you entered is incorrect.",
    });
    expect(message).toBe("Error: The password you entered is incorrect.");
  });

  it("guides operators on wp-login.php redirect/reauth loops", () => {
    const message = diagnoseAuthFailure({
      finalUrl: "https://gx.six.my/wp-login.php?reauth=1",
      title: "Log In ‹ Grease Expert",
    });
    expect(message).toMatch(/www vs non-www/i);
  });
});

describe("isAllowedPreAuthPost", () => {
  it("allows standard /wp-login.php submissions", () => {
    expect(
      isAllowedPreAuthPost("POST", "https://example.com/wp-login.php", {
        isNavigationRequest: true,
      }),
    ).toBe(true);
  });

  it("allows custom WordPress login slug form submissions before dashboard access", () => {
    expect(
      isAllowedPreAuthPost("POST", "https://example.com/custom-portal-login/", {
        isNavigationRequest: true,
        postData: "log=admin&pwd=secret&wp-submit=Log+In",
      }),
    ).toBe(true);
  });

  it("blocks WordPress admin mutation endpoints even when allowLoginPost is true", () => {
    expect(
      isAllowedPreAuthPost("POST", "https://example.com/wp-admin/plugins.php", {
        isNavigationRequest: true,
      }),
    ).toBe(false);
    expect(
      isAllowedPreAuthPost("POST", "https://example.com/wp-admin/post.php", {
        isNavigationRequest: false,
      }),
    ).toBe(false);
  });
});

describe("isSafeAjaxPostBody", () => {
  it("blocks Elementor save_builder and autosave payloads even under action=elementor_ajax", () => {
    expect(
      isSafeAjaxPostBody(
        "action=elementor_ajax&actions=%7B%22save_builder%22%3A%7B%22action%22%3A%22save_builder%22%2C%22data%22%3A%7B%22status%22%3A%22autosave%22%7D%7D%7D",
      ),
    ).toBe(false);
    expect(
      isSafeAjaxPostBody("action=heartbeat&data%5Bwp_autosave%5D%5Bpost_id%5D=12"),
    ).toBe(false);
  });

  it("allows read-only Elementor config and attachment queries", () => {
    expect(
      isSafeAjaxPostBody(
        "action=elementor_ajax&actions=%7B%22get_widgets_config%22%3A%7B%22action%22%3A%22get_widgets_config%22%7D%7D",
      ),
    ).toBe(true);
    expect(isSafeAjaxPostBody("action=query-attachments&post_id=24")).toBe(true);
  });
});
