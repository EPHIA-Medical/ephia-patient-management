import { NextRequest, NextResponse } from "next/server";
import {
  MAX_ENTRIES_PER_CALL, cleanEntry, cleanupOldEntries, dropUnimported, isDay, isUuid, keyFingerprint, linkedPublicKey, listEntries,
  syncSecretOk, upsertEntries, type InboxEntryInput,
} from "@/lib/course-sync";

// Server to server only: the inbox of one connected account, as admin.ephia.de sees it.
// GET ?user_id=…&from=YYYY-MM-DD → { linked: true, key_fp, entries: [{ ref, tag, course_day, revoked, imported }] }
//                                  | { linked: false } when the account ended the connection
// PUT { user_id, key_fp, entries: [{ ref, tag, wrapped_key, iv, ciphertext, course_day }] } → { written }
//     409 not_linked | key_changed: nothing is stored, admin.ephia.de has to reconnect
//
// Entries are ciphertext for the account's key. Nothing here can read them.

export const runtime = "nodejs";

const unauthorized = () => NextResponse.json({ error: "unauthorized" }, { status: 401 });

export async function GET(req: NextRequest) {
  if (!syncSecretOk(req.headers.get("authorization"))) return unauthorized();
  const userId = req.nextUrl.searchParams.get("user_id");
  const from = req.nextUrl.searchParams.get("from");
  if (!isUuid(userId) || !isDay(from)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const key = await linkedPublicKey(userId);
    if (!key) {
      // Not connected: ciphertext nobody imported has no reason to stay.
      // Patients already made from entries are not touched from here.
      await dropUnimported(userId, from);
      return NextResponse.json({ linked: false });
    }
    await cleanupOldEntries(userId, from);
    const rows = await listEntries(userId, from);
    return NextResponse.json({
      linked: true,
      key_fp: keyFingerprint(key),
      entries: rows.map((r) => ({ ref: r.ref, tag: r.tag, course_day: r.course_day, revoked: !!r.revoked_at, imported: !!r.imported_at })),
    });
  } catch (e) {
    console.error("[course-sync] list failed:", e);
    return NextResponse.json({ error: "not_set_up" }, { status: 503 });
  }
}

export async function PUT(req: NextRequest) {
  if (!syncSecretOk(req.headers.get("authorization"))) return unauthorized();
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  if (!isUuid(body.user_id) || typeof body.key_fp !== "string" || !Array.isArray(body.entries)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (body.entries.length > MAX_ENTRIES_PER_CALL) return NextResponse.json({ error: "too_many" }, { status: 413 });
  const entries: InboxEntryInput[] = [];
  const seen = new Set<string>();
  for (const raw of body.entries) {
    const e = cleanEntry(raw);
    if (!e || seen.has(e.ref)) return NextResponse.json({ error: "bad_entry" }, { status: 400 });
    seen.add(e.ref);
    entries.push(e);
  }
  try {
    const key = await linkedPublicKey(body.user_id);
    if (!key) return NextResponse.json({ error: "not_linked" }, { status: 409 });
    // Entries encrypted to a key the account has replaced could never be opened.
    if (keyFingerprint(key) !== body.key_fp) return NextResponse.json({ error: "key_changed" }, { status: 409 });
    const written = await upsertEntries(body.user_id, entries);
    return NextResponse.json({ written });
  } catch (e) {
    console.error("[course-sync] upsert failed:", e);
    return NextResponse.json({ error: "not_set_up" }, { status: 503 });
  }
}
