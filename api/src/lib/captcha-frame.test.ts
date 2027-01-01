import { afterEach, describe, expect, it, vi } from "vitest";
import { captchaFrameHeaders, captchaFrameHtml, captchaParentOrigins, captchaSiteKey } from "./captcha-frame";
import { GET } from "@/app/captcha/route";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("captcha frame", () => {
  it("is off without a site key", () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", "");
    expect(captchaSiteKey()).toBeNull();
    expect(GET().status).toBe(404);
  });

  it("rejects a malformed site key instead of printing it into the page", () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", '0x4AAA"</script><script>alert(1)');
    expect(captchaSiteKey()).toBeNull();
  });

  it("allows only the app origin in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://invoicing.ephia.de/");
    expect(captchaParentOrigins()).toEqual(["https://invoicing.ephia.de"]);
  });

  it("serves the frame with a policy that names the app as only ancestor", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://invoicing.ephia.de/");
    vi.stubEnv("TURNSTILE_SITE_KEY", "0x4AAAAAAAtestkey_123");
    const res = GET();
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") || "";
    expect(csp).toContain("frame-ancestors https://invoicing.ephia.de");
    expect(csp).toContain("default-src 'none'");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const html = await res.text();
    const nonce = /nonce="([^"]+)"/.exec(html)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toContain(`'nonce-${nonce}'`);
    expect(html).toContain('"siteKey":"0x4AAAAAAAtestkey_123"');
    expect(html).toContain('"parentOrigins":["https://invoicing.ephia.de"]');
  });

  it("uses a fresh nonce per response", async () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", "0x4AAAAAAAtestkey_123");
    const a = GET().headers.get("content-security-policy");
    const b = GET().headers.get("content-security-policy");
    expect(a).not.toBe(b);
  });

  it("escapes < in the embedded config", () => {
    const html = captchaFrameHtml("0x4AAAAAAAtestkey_123", ["https://a.test/<x>"], "n");
    expect(html).not.toContain("<x>");
    expect(captchaFrameHeaders(["https://a.test"], "n")["Content-Security-Policy"]).toContain("frame-ancestors https://a.test");
  });
});
