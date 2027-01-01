// Cloudflare Turnstile for password sign-in, sign-up and password reset.
//
// No third-party script may run in this origin (it holds the session and
// the encryption key, see index.html). Turnstile therefore runs in an
// iframe served by our API (api/src/lib/captcha-frame.ts), a different
// origin. Only the token crosses over, by postMessage.
//
// Switches, in this order:
//   1. TURNSTILE_SITE_KEY on the API service (Railway). Until then
//      GET /captcha answers 404.
//   2. CAPTCHA_FRAME_URL below, from "" to "https://api.pms.ephia.de/captcha".
//      From then on the auth requests carry a token. Supabase ignores it
//      while its own CAPTCHA setting is off.
//   3. Supabase dashboard, Authentication > Attack Protection, with the
//      Turnstile secret. From then on a request without a valid token is
//      refused.
// Never do 3 before 2 is deployed: every login would fail.
//
// Fails open: a blocked frame or a timeout yields no token and the request
// is sent anyway. Supabase then decides; captchaErrorMessage() translates
// its refusal.

export const CAPTCHA_FRAME_URL = "https://api.pms.ephia.de/captcha";

const MESSAGE_SOURCE = "ephia-captcha";
// Without an interaction a challenge takes a second or two.
const SILENT_TIMEOUT_MS = 15000;
// Once the box is shown, give the person time to tick it.
const INTERACTIVE_TIMEOUT_MS = 90000;

export const CAPTCHA_FAILED_MESSAGE =
  "Die Sicherheitsprüfung hat nicht geklappt. Bitte lade die Seite neu und versuche es noch einmal. Falls Du einen Werbeblocker nutzt, schalte ihn für diese Seite aus.";

// German text for Supabase's captcha refusal, null for every other error body.
export function captchaErrorMessage(data) {
  if (!data) return null;
  const text = [data.error_code, data.code, data.msg, data.message, data.error_description, data.error]
    .filter((v) => typeof v === "string")
    .join(" ");
  return /captcha/i.test(text) ? CAPTCHA_FAILED_MESSAGE : null;
}

// Body fields Supabase Auth reads the token from. Empty object when there
// is no token, so callers can spread it unconditionally.
export async function captchaBodyFields() {
  const token = await getCaptchaToken();
  return token ? { gotrue_meta_security: { captcha_token: token } } : {};
}

let frame = null; // { iframe, overlay, card, origin, loaded: Promise<boolean> }
let pending = null; // settle function of the request in flight

function buildFrame(url) {
  const origin = new URL(url).origin;

  const overlay = document.createElement("div");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Sicherheitsprüfung");
  // The frame must be rendered and on screen while Cloudflare checks
  // silently: in a display:none frame the browser pauses rendering work the
  // check relies on, and Cloudflare then asks for the checkbox every time.
  // So the overlay is always laid out and only made visible (and clickable)
  // when a person has to act, see setInteractive().
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:transparent;pointer-events:none;";
  overlay.setAttribute("aria-hidden", "true");

  const card = document.createElement("div");
  card.style.cssText =
    "background:#fff;border-radius:10px;padding:24px;max-width:360px;width:100%;box-shadow:0 10px 30px rgba(0,0,0,0.2);font-family:inherit;text-align:center;opacity:0;";

  const text = document.createElement("p");
  text.textContent = "Kurze Sicherheitsprüfung vor der Anmeldung";
  text.style.cssText = "margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#000;";

  const iframe = document.createElement("iframe");
  iframe.title = "Sicherheitsprüfung";
  // No sandbox attribute: it would be inherited by Cloudflare's own inner
  // frame and strip signals its check uses. The frame is a different origin
  // and cannot reach this page either way.
  iframe.setAttribute("referrerpolicy", "no-referrer");
  iframe.style.cssText = "border:0;width:300px;max-width:100%;height:70px;display:block;margin:0 auto;";

  card.appendChild(text);
  card.appendChild(iframe);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const loaded = new Promise((resolve) => {
    iframe.addEventListener("load", () => resolve(true), { once: true });
    iframe.addEventListener("error", () => resolve(false), { once: true });
  });
  iframe.src = url;

  return { iframe, overlay, card, origin, loaded };
}

function setInteractive(f, on) {
  f.overlay.style.background = on ? "rgba(0,0,0,0.45)" : "transparent";
  f.overlay.style.pointerEvents = on ? "auto" : "none";
  f.card.style.opacity = on ? "1" : "0";
  if (on) f.overlay.removeAttribute("aria-hidden");
  else f.overlay.setAttribute("aria-hidden", "true");
}

function onMessage(event) {
  if (!frame || event.origin !== frame.origin || event.source !== frame.iframe.contentWindow) return;
  const data = event.data;
  if (!data || data.source !== MESSAGE_SOURCE) return;
  if (data.type === "interactive") {
    setInteractive(frame, Boolean(data.on));
    if (data.on && pending) pending.extend();
    return;
  }
  if (!pending) return;
  if (data.type === "token" && typeof data.token === "string" && data.token) pending.settle(data.token);
  else if (data.type === "failed") pending.settle(undefined);
}

// Resolves with a fresh, single-use token, or undefined when there is none
// to send (switched off, frame blocked, challenge failed, timeout).
// `frameUrl` exists for the local harness only; the app never passes it.
export async function getCaptchaToken(frameUrl = CAPTCHA_FRAME_URL) {
  if (!frameUrl || typeof window === "undefined") return undefined;

  try {
    if (!frame) {
      frame = buildFrame(frameUrl);
      window.addEventListener("message", onMessage);
    }
    const current = frame;

    // A request still in flight loses to the new one.
    if (pending) pending.settle(undefined);

    const loaded = await Promise.race([
      current.loaded,
      new Promise((resolve) => setTimeout(() => resolve(false), SILENT_TIMEOUT_MS)),
    ]);
    if (!loaded || !current.iframe.contentWindow) return undefined;

    return await new Promise((resolve) => {
      let timer = setTimeout(() => settle(undefined), SILENT_TIMEOUT_MS);
      const settle = (token) => {
        clearTimeout(timer);
        if (pending && pending.settle === settle) pending = null;
        setInteractive(current, false);
        resolve(token);
      };
      const extend = () => {
        clearTimeout(timer);
        timer = setTimeout(() => settle(undefined), INTERACTIVE_TIMEOUT_MS);
      };
      pending = { settle, extend };
      current.iframe.contentWindow.postMessage({ source: MESSAGE_SOURCE, type: "execute" }, current.origin);
    });
  } catch {
    return undefined;
  }
}
