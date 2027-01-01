// Cloudflare Turnstile for the app's password sign-in, sign-up and reset.
//
// The app's origin holds the session and the encryption key, so no
// third-party script may run there (index.html). Turnstile therefore runs
// in a page of THIS service (GET /captcha), which the app embeds as an
// iframe. The frame is a different origin: Cloudflare's script can read
// nothing of the app, and the only thing that crosses the boundary is the
// token, posted to the app's origin.
//
// Protocol (window.postMessage, every message has source "ephia-captcha"):
//   app   -> frame  { type: "execute" }               run one challenge
//   frame -> app    { type: "token", token }          solved
//   frame -> app    { type: "failed" }                script blocked, error, timeout
//   frame -> app    { type: "interactive", on }       a person has to tick the box
// The frame answers only to the origin that asked, and only if that origin
// is on the allowlist; the same list is the frame-ancestors policy.
//
// Off while TURNSTILE_SITE_KEY is unset: the route answers 404.

export const CAPTCHA_MESSAGE_SOURCE = "ephia-captcha";

const SITE_KEY_PATTERN = /^[0-9A-Za-z_-]{10,100}$/;

export function captchaSiteKey(): string | null {
  const key = (process.env.TURNSTILE_SITE_KEY || "").trim();
  return SITE_KEY_PATTERN.test(key) ? key : null;
}

// Origins that may embed the frame: the app, and the two local Vite ports
// outside production.
export function captchaParentOrigins(): string[] {
  const origins: string[] = [];
  try {
    origins.push(new URL(process.env.APP_URL || "https://invoicing.ephia.de/").origin);
  } catch {
    origins.push("https://invoicing.ephia.de");
  }
  if (process.env.NODE_ENV !== "production") {
    origins.push("http://localhost:5173", "http://localhost:4173");
  }
  return origins;
}

export function captchaFrameHeaders(parentOrigins: string[], nonce: string): Record<string, string> {
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' https://challenges.cloudflare.com`,
    "frame-src https://challenges.cloudflare.com",
    "connect-src https://challenges.cloudflare.com",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${parentOrigins.join(" ")}`,
  ].join("; ");
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": csp,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
}

export function captchaFrameHtml(siteKey: string, parentOrigins: string[], nonce: string): string {
  // JSON inside a script element: "<" must not appear literally.
  const config = JSON.stringify({ siteKey, parentOrigins, source: CAPTCHA_MESSAGE_SOURCE }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sicherheitsprüfung</title>
<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}#w{display:flex;justify-content:center}</style>
</head>
<body>
<div id="w"></div>
<script nonce="${nonce}">
(function () {
  var cfg = ${config};
  var parentOrigin = null;
  var widget = null;
  var ready = false;
  var broken = false;
  var wanted = false;

  function send(msg) {
    if (!parentOrigin) return;
    msg.source = cfg.source;
    window.parent.postMessage(msg, parentOrigin);
  }

  function run() {
    wanted = false;
    try {
      window.turnstile.reset(widget);
      window.turnstile.execute(widget);
    } catch (e) {
      send({ type: "failed" });
    }
  }

  window.addEventListener("message", function (e) {
    if (e.source !== window.parent) return;
    if (cfg.parentOrigins.indexOf(e.origin) === -1) return;
    var d = e.data;
    if (!d || d.source !== cfg.source || d.type !== "execute") return;
    parentOrigin = e.origin;
    if (broken) send({ type: "failed" });
    else if (ready) run();
    else wanted = true;
  });

  window.ephiaTurnstileLoaded = function () {
    try {
      widget = window.turnstile.render("#w", {
        sitekey: cfg.siteKey,
        execution: "execute",
        appearance: "interaction-only",
        language: "de",
        callback: function (token) { send({ type: "token", token: token }); },
        "error-callback": function () { send({ type: "failed" }); return true; },
        "timeout-callback": function () { send({ type: "failed" }); },
        "unsupported-callback": function () { send({ type: "failed" }); },
        "before-interactive-callback": function () { send({ type: "interactive", on: true }); },
        "after-interactive-callback": function () { send({ type: "interactive", on: false }); }
      });
      ready = true;
      if (wanted) run();
    } catch (e) {
      broken = true;
      if (wanted) send({ type: "failed" });
    }
  };

  var s = document.createElement("script");
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ephiaTurnstileLoaded";
  s.async = true;
  s.onerror = function () {
    broken = true;
    if (wanted) send({ type: "failed" });
  };
  document.head.appendChild(s);
})();
</script>
</body>
</html>`;
}
