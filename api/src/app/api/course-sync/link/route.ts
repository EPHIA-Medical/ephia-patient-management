import { NextRequest, NextResponse } from "next/server";
import { isDay, isUuid, keyFingerprint, redeemLinkCode, syncSecretOk, unlink } from "@/lib/course-sync";

// Server to server only: admin.ephia.de connects a Dozent:in's profile to a
// PMS account and ends that connection again.
// POST   { code }              → { user_id, public_key, key_fp } | 404 (unknown, used or expired code)
// DELETE ?user_id=…&today=…    → { ok: true }; upcoming inbox entries are revoked

export const runtime = "nodejs";

const unauthorized = () => NextResponse.json({ error: "unauthorized" }, { status: 401 });

export async function POST(req: NextRequest) {
  if (!syncSecretOk(req.headers.get("authorization"))) return unauthorized();
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  try {
    const linked = await redeemLinkCode(typeof body.code === "string" ? body.code : "");
    if (!linked) return NextResponse.json({ error: "invalid_code" }, { status: 404 });
    return NextResponse.json({ user_id: linked.userId, public_key: linked.publicKey, key_fp: keyFingerprint(linked.publicKey) });
  } catch (e) {
    console.error("[course-sync] link failed:", e);
    return NextResponse.json({ error: "not_set_up" }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!syncSecretOk(req.headers.get("authorization"))) return unauthorized();
  const userId = req.nextUrl.searchParams.get("user_id");
  const today = req.nextUrl.searchParams.get("today");
  if (!isUuid(userId) || !isDay(today)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    await unlink(userId, today);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[course-sync] unlink failed:", e);
    return NextResponse.json({ error: "not_set_up" }, { status: 503 });
  }
}
