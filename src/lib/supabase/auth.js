import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./client";
import { captchaBodyFields, captchaErrorMessage } from "../captcha";
import { passwordErrorMessage } from "../passwordRules";

// Sign-up, password sign-in and recover carry a Turnstile token once the
// captcha is switched on (src/lib/captcha.js). Only a body field is added:
// email, password and everything derived from the password stay as they are.

export async function supabaseSignUp(email, password) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ email, password, ...(await captchaBodyFields()) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(captchaErrorMessage(data) || passwordErrorMessage(data) || data.msg || data.message || "Signup failed");
  return data;
}

export async function supabaseSignIn(email, password) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ email, password, ...(await captchaBodyFields()) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(captchaErrorMessage(data) || data.error_description || data.message || "Login failed");
  return data;
}

export async function supabaseSignOut(accessToken) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  return res.ok;
}

export async function supabaseResetPassword(email) {
  // Use the implicit (hash) recovery flow rather than PKCE. PKCE requires a
  // code_verifier to survive from the request to the link-click, but it's stored
  // per browsing context — opening the reset email in a new tab / mail app /
  // other device loses it, which made every reset fail with "link invalid".
  // The implicit flow carries the token in the redirect URL hash, so no
  // client-side state is needed (handled in App.jsx checkSession).
  const res = await fetch(`${SUPABASE_URL}/auth/v1/recover`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({
      email,
      redirect_to: "https://invoicing.ephia.de/",
      ...(await captchaBodyFields()),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(captchaErrorMessage(data) || data.error_description || data.msg || data.message || data.error || "Passwort-Reset fehlgeschlagen");
  return data;
}

export function generateCodeVerifier() {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export async function supabaseGetUser(accessToken) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Get user failed");
  return data;
}

export async function supabaseRefreshToken(refreshToken) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || "Token refresh failed");
  return data;
}
