import { randomBytes } from "node:crypto";
import { captchaFrameHeaders, captchaFrameHtml, captchaParentOrigins, captchaSiteKey } from "@/lib/captcha-frame";

export const dynamic = "force-dynamic";

// The Turnstile frame the app embeds for sign-in, sign-up and password
// reset (src/lib/captcha-frame.ts explains why it lives on this origin).
// 404 until TURNSTILE_SITE_KEY is set.
export function GET() {
  const siteKey = captchaSiteKey();
  if (!siteKey) return new Response("Not found", { status: 404 });
  const nonce = randomBytes(16).toString("base64");
  const origins = captchaParentOrigins();
  return new Response(captchaFrameHtml(siteKey, origins, nonce), {
    status: 200,
    headers: captchaFrameHeaders(origins, nonce),
  });
}
