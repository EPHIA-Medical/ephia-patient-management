import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./_resolve-hooks.mjs", import.meta.url);

const { CAPTCHA_FRAME_URL, CAPTCHA_FAILED_MESSAGE, captchaErrorMessage, captchaBodyFields, getCaptchaToken } =
  await import("../src/lib/captcha.js");

test("the captcha frame is served by our own API", () => {
  assert.equal(CAPTCHA_FRAME_URL, "https://api.pms.ephia.de/captcha");
});

test("outside a browser: no token and no extra body field", async () => {
  assert.equal(await getCaptchaToken(), undefined);
  assert.deepEqual(await captchaBodyFields(), {});
});

test("Supabase's captcha refusal is translated", () => {
  assert.equal(captchaErrorMessage({ error_code: "captcha_failed", msg: "x" }), CAPTCHA_FAILED_MESSAGE);
  assert.equal(captchaErrorMessage({ msg: "captcha protection: request disallowed (no-token)" }), CAPTCHA_FAILED_MESSAGE);
  assert.equal(captchaErrorMessage({ error_description: "Captcha verification process failed" }), CAPTCHA_FAILED_MESSAGE);
});

test("other errors are left alone", () => {
  assert.equal(captchaErrorMessage({ error_description: "Invalid login credentials" }), null);
  assert.equal(captchaErrorMessage(null), null);
});
