import { NextRequest, NextResponse } from "next/server";
import { MAX_ENTRIES_PER_CALL, isRef, isUuid, revokeEntries, syncSecretOk } from "@/lib/course-sync";

// Server to server only: admin.ephia.de takes bookings back (cancelled, moved
// to another Dozent:in, reassigned to another person).
// POST { user_id, refs: [...] } → { ok: true }
// The entry stays, marked revoked and without ciphertext, until the account's
// browser has removed the patient it made from it.

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!syncSecretOk(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  const refs = body.refs;
  if (!isUuid(body.user_id) || !Array.isArray(refs) || refs.length > MAX_ENTRIES_PER_CALL || !refs.every(isRef)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  try {
    await revokeEntries(body.user_id, refs as string[]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[course-sync] revoke failed:", e);
    return NextResponse.json({ error: "not_set_up" }, { status: 503 });
  }
}
