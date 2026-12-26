import { NextRequest, NextResponse } from "next/server";
import { corsHeaders } from "@/lib/shares";
import { courseSyncEligible, emailFromToken } from "@/lib/course-sync";

// Called by the app with the practice's own session: may this account see
// the "EPHIA-Kurse" settings? Only accounts whose login address belongs to a
// Dozent:in in admin.ephia.de do. This service asks admin.ephia.de (shared
// secret); the browser never talks to it.
//
//   GET → { eligible: boolean }
//
// Any failure answers false: the section stays hidden rather than open.

export const runtime = "nodejs";

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

export async function GET(req: NextRequest) {
  const headers = { ...corsHeaders(req.headers.get("origin")), "Cache-Control": "no-store" };
  const user = await emailFromToken(req.headers.get("authorization")).catch(() => null);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers });
  try {
    return NextResponse.json({ eligible: await courseSyncEligible(user.id, user.email) }, { headers });
  } catch (e) {
    console.error("[course-sync] eligibility failed:", e);
    return NextResponse.json({ eligible: false }, { headers });
  }
}
