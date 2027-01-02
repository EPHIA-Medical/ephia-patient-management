import { register } from "node:module";
register("./_resolve-hooks.mjs", import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";

const { MIN_PASSWORD_LENGTH, LEAKED_PASSWORD_MESSAGE, WEAK_PASSWORD_MESSAGE, PASSWORD_TOO_SHORT_MESSAGE, passwordErrorMessage } =
  await import("../src/lib/passwordRules.js");

test("new passwords need 8 characters", () => {
  assert.equal(MIN_PASSWORD_LENGTH, 8);
  assert.match(PASSWORD_TOO_SHORT_MESSAGE, /mindestens 8 Zeichen/);
});

test("a leaked password gets its own message", () => {
  assert.equal(
    passwordErrorMessage({ code: 422, error_code: "weak_password", msg: "Password is known to be weak and easy to guess, please choose a different one.", weak_password: { reasons: ["pwned"] } }),
    LEAKED_PASSWORD_MESSAGE,
  );
});

test("other strength refusals get the general message", () => {
  assert.equal(
    passwordErrorMessage({ error_code: "weak_password", msg: "Password should be at least 8 characters.", weak_password: { reasons: ["length"] } }),
    WEAK_PASSWORD_MESSAGE,
  );
});

test("other errors are left alone", () => {
  assert.equal(passwordErrorMessage({ error_code: "same_password", msg: "New password should be different from the old password." }), null);
  assert.equal(passwordErrorMessage({ code: 422, msg: "User already registered" }), null);
  assert.equal(passwordErrorMessage(null), null);
});
