// Rules and messages for NEW passwords (sign-up, reset link, change in
// settings). Existing shorter passwords keep working for sign-in: nothing
// here is applied to the current password, and nothing here takes part in
// deriving keys from it.

export const MIN_PASSWORD_LENGTH = 8;

export const PASSWORD_TOO_SHORT_MESSAGE = `Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen lang sein.`;

export const LEAKED_PASSWORD_MESSAGE =
  "Dieses Passwort taucht in bekannten Datenlecks auf und ist deshalb nicht sicher. Bitte wähle ein anderes Passwort.";

export const WEAK_PASSWORD_MESSAGE =
  "Dieses Passwort ist nicht sicher genug. Bitte wähle ein längeres oder weniger gebräuchliches Passwort.";

// German text for a password Supabase Auth refuses, null for every other
// error body. With leaked-password protection on, Supabase answers
// error_code "weak_password" with weak_password.reasons ["pwned"]; the same
// code covers its own length and character rules.
export function passwordErrorMessage(data) {
  if (!data) return null;
  const text = [data.msg, data.message, data.error_description, data.error]
    .filter((v) => typeof v === "string")
    .join(" ");
  const reasons = Array.isArray(data.weak_password?.reasons) ? data.weak_password.reasons : [];
  if (reasons.includes("pwned") || /pwned|known to be weak|easy to guess/i.test(text)) return LEAKED_PASSWORD_MESSAGE;
  const code = data.error_code || data.code;
  if (code === "weak_password" || /weak password/i.test(text)) return WEAK_PASSWORD_MESSAGE;
  return null;
}
