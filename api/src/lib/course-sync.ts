/**
 * Course patients from admin.ephia.de (migration 0011).
 *
 * admin.ephia.de keeps one inbox entry per Proband:in booking on a course day
 * of a connected Dozent:in. It encrypts each entry to that account's public
 * key before it gets here; this service stores and lists ciphertext and never
 * holds a key that opens it. The Dozent:in's browser turns entries into
 * patients (src/lib/courseSync.js in the app).
 *
 * Server to server only, shared secret PMS_COURSE_SYNC_SECRET (falls back to
 * PMS_INVITE_SECRET, which both services already share).
 */
import crypto from "node:crypto";
import { supabaseUrl } from "@/lib/auth-hook";
import { b64url, rest, restJson, serviceHeaders } from "@/lib/shares";

export const LINK_CODE_MINUTES = 15;
export const MAX_ENTRIES_PER_CALL = 500;
// Entries whose course day is this long past are removed for good.
export const INBOX_RETENTION_DAYS = 30;

// ── shared secret ──

export function syncSecretOk(authHeader: string | null): boolean {
  const secret = process.env.PMS_COURSE_SYNC_SECRET || process.env.PMS_INVITE_SECRET || "";
  if (secret.length < 32) return false;
  const given = (authHeader || "").replace(/^Bearer\s+/i, "");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

// ── who may see the settings ──

/** The account behind a browser request and its login address, verified by Supabase Auth. */
export async function emailFromToken(authHeader: string | null): Promise<{ id: string; email: string } | null> {
  const token = (authHeader || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const res = await fetch(`${supabaseUrl()}/auth/v1/user`, { headers: { ...serviceHeaders(), Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: string; email?: string; email_confirmed_at?: string | null; confirmed_at?: string | null };
  // An unconfirmed address proves nothing about who is asking.
  if (!user?.id || !user.email || !(user.email_confirmed_at || user.confirmed_at)) return null;
  return { id: user.id, email: user.email };
}

const ELIGIBLE_TTL_MS = 5 * 60_000;
const eligibleCache = new Map<string, { at: number; eligible: boolean }>();

/**
 * Asks admin.ephia.de whether this login address belongs to a Dozent:in
 * there. Only those accounts see the "EPHIA-Kurse" settings. Cached for a
 * few minutes per account; throws when admin.ephia.de cannot be asked.
 */
export async function courseSyncEligible(userId: string, email: string, nowMs = Date.now()): Promise<boolean> {
  const hit = eligibleCache.get(userId);
  if (hit && nowMs - hit.at < ELIGIBLE_TTL_MS) return hit.eligible;
  const secret = process.env.PMS_COURSE_SYNC_SECRET || process.env.PMS_INVITE_SECRET || "";
  if (secret.length < 32) throw new Error("course sync secret not set");
  const base = (process.env.ADMIN_API_URL || "https://admin.ephia.de").replace(/\/+$/, "");
  const res = await fetch(`${base}/api/pms-link/eligible`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`admin eligibility check failed (${res.status})`);
  const eligible = ((await res.json()) as { eligible?: boolean }).eligible === true;
  eligibleCache.set(userId, { at: nowMs, eligible });
  return eligible;
}

// ── validation ──

export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const isRef = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v);
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const isB64 = (v: unknown, maxLen: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= maxLen && /^[A-Za-z0-9+/]+={0,2}$/.test(v);

/** Codes are shown as XXXX-XXXX-XXXX; case, blanks and dashes do not matter. */
export function normaliseLinkCode(v: unknown): string {
  return typeof v === "string" ? v.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
}

/** Same hash the app writes into profiles.course_sync_code_hash. */
export function hashLinkCode(code: string): string {
  return b64url(crypto.createHash("sha256").update(normaliseLinkCode(code)).digest());
}

/** Lets admin.ephia.de notice that the account made a new key pair. */
export function keyFingerprint(spkiBase64: string): string {
  return b64url(crypto.createHash("sha256").update(Buffer.from(spkiBase64, "base64")).digest());
}

export interface InboxEntryInput {
  ref: string;
  tag: string;
  wrapped_key: string;
  iv: string;
  ciphertext: string;
  course_day: string;
}

export function cleanEntry(raw: unknown): InboxEntryInput | null {
  const e = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!isRef(e.ref) || !isRef(e.tag) || !isDay(e.course_day)) return null;
  if (!isB64(e.wrapped_key, 1024) || !isB64(e.iv, 24) || !isB64(e.ciphertext, 16384)) return null;
  return { ref: e.ref, tag: e.tag, wrapped_key: e.wrapped_key, iv: e.iv, ciphertext: e.ciphertext, course_day: e.course_day };
}

// ── link ──

interface ProfileKeyRow {
  id: string;
  course_sync_public_key: string | null;
  course_sync_code_expires_at: string | null;
  course_sync_linked_at: string | null;
}

const PROFILE_SELECT = "id,course_sync_public_key,course_sync_code_expires_at,course_sync_linked_at";

/** Redeems a one-time code. Null when it is unknown, used or expired. */
export async function redeemLinkCode(code: string, nowMs = Date.now()): Promise<{ userId: string; publicKey: string } | null> {
  if (normaliseLinkCode(code).length < 12) return null;
  const hash = hashLinkCode(code);
  const rows = await restJson<ProfileKeyRow[]>(`profiles?course_sync_code_hash=eq.${encodeURIComponent(hash)}&select=${PROFILE_SELECT}&limit=2`);
  if (rows.length !== 1) return null;
  const p = rows[0];
  if (!p.course_sync_public_key || !p.course_sync_code_expires_at) return null;
  if (new Date(p.course_sync_code_expires_at).getTime() <= nowMs) return null;
  // The hash in the filter makes the redeem single-use even under a race.
  const updated = await restJson<{ id: string }[]>(
    `profiles?id=eq.${p.id}&course_sync_code_hash=eq.${encodeURIComponent(hash)}`,
    {
      method: "PATCH",
      prefer: "return=representation",
      body: JSON.stringify({ course_sync_code_hash: null, course_sync_code_expires_at: null, course_sync_linked_at: new Date(nowMs).toISOString() }),
    },
  );
  if (updated.length !== 1) return null;
  return { userId: p.id, publicKey: p.course_sync_public_key };
}

/** The account's current key, or null when it is not (or no longer) connected. */
export async function linkedPublicKey(userId: string): Promise<string | null> {
  const rows = await restJson<ProfileKeyRow[]>(`profiles?id=eq.${userId}&select=${PROFILE_SELECT}`);
  const p = rows[0];
  return p && p.course_sync_linked_at && p.course_sync_public_key ? p.course_sync_public_key : null;
}

/** admin.ephia.de ends the connection: upcoming entries are revoked, the account shows "nicht verbunden". */
export async function unlink(userId: string, today: string): Promise<void> {
  // The link goes first: from here on a PUT is refused, so nothing can
  // arrive after the revoke below.
  const res = await rest(`profiles?id=eq.${userId}`, {
    method: "PATCH",
    body: JSON.stringify({ course_sync_linked_at: null, course_sync_code_hash: null, course_sync_code_expires_at: null }),
  });
  if (!res.ok) throw new Error(`profiles unlink failed (${res.status}): ${await res.text().catch(() => "")}`);
  await revokeUpcoming(userId, today);
}

/** Takes back every entry from `today` on: the explicit end of a connection by admin.ephia.de. */
export async function revokeUpcoming(userId: string, today: string): Promise<void> {
  await revokeWhere(`user_id=eq.${userId}&course_day=gte.${today}&revoked_at=is.null`);
}

/**
 * For an account that is not connected: drops entries that never became a
 * patient. Entries that did are left alone, because a missing link is not a
 * revocation. The account may have ended the connection itself, and its
 * patients stay then.
 */
export async function dropUnimported(userId: string, today: string): Promise<void> {
  await revokeWhere(`user_id=eq.${userId}&course_day=gte.${today}&revoked_at=is.null&imported_at=is.null&patient_id=is.null`);
}

// ── entries ──

export interface InboxStatusRow { ref: string; tag: string; course_day: string; revoked_at: string | null; imported_at: string | null }

/** What admin.ephia.de compares its bookings with: entries from `fromDay` on. */
export async function listEntries(userId: string, fromDay: string): Promise<InboxStatusRow[]> {
  return restJson<InboxStatusRow[]>(
    `course_patient_inbox?user_id=eq.${userId}&course_day=gte.${fromDay}&select=ref,tag,course_day,revoked_at,imported_at&order=course_day.asc&limit=5000`,
  );
}

/**
 * Inserts new entries and replaces the content of changed ones. A replaced
 * entry keeps what the browser recorded (patient_id, imported_tag), so the
 * browser updates the same patient instead of making a second one.
 */
export async function upsertEntries(userId: string, entries: InboxEntryInput[], nowMs = Date.now()): Promise<number> {
  if (entries.length === 0) return 0;
  const now = new Date(nowMs).toISOString();
  const rows = entries.map((e) => ({ user_id: userId, ...e, revoked_at: null, updated_at: now }));
  const res = await rest("course_patient_inbox?on_conflict=user_id,ref", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw new Error(`course_patient_inbox upsert failed (${res.status}): ${await res.text().catch(() => "")}`);
  return rows.length;
}

async function revokeWhere(filter: string, nowMs = Date.now()): Promise<void> {
  const now = new Date(nowMs).toISOString();
  const res = await rest(`course_patient_inbox?${filter}`, {
    method: "PATCH",
    body: JSON.stringify({ revoked_at: now, wrapped_key: null, iv: null, ciphertext: null, updated_at: now }),
  });
  if (!res.ok) throw new Error(`course_patient_inbox revoke failed (${res.status}): ${await res.text().catch(() => "")}`);
}

/** Marks entries revoked and drops their ciphertext. The browser removes the patient and the entry. */
export async function revokeEntries(userId: string, refs: string[]): Promise<void> {
  if (refs.length === 0) return;
  await revokeWhere(`user_id=eq.${userId}&ref=in.(${refs.join(",")})&revoked_at=is.null`);
}

/** Entries long past their course day carry nothing anybody still needs. */
export async function cleanupOldEntries(userId: string, today: string): Promise<void> {
  const cutoff = new Date(Date.parse(today) - INBOX_RETENTION_DAYS * 86400_000).toISOString().slice(0, 10);
  await rest(`course_patient_inbox?user_id=eq.${userId}&course_day=lt.${cutoff}`, { method: "DELETE" }).catch(() => undefined);
}
