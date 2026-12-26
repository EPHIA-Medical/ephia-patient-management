import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanEntry, hashLinkCode, isRef, keyFingerprint, normaliseLinkCode, syncSecretOk } from "@/lib/course-sync";
import { GET as listRoute, PUT as putRoute } from "@/app/api/course-sync/entries/route";
import { DELETE as unlinkRoute, POST as linkRoute } from "@/app/api/course-sync/link/route";
import { POST as revokeRoute } from "@/app/api/course-sync/revoke/route";
import { GET as eligibilityRoute } from "@/app/api/course-sync/eligibility/route";

const SECRET = "s".repeat(40);
const SUPA = "https://supa.test";
const USER = "11111111-2222-3333-4444-555555555555";
const KEY = crypto.randomBytes(64).toString("base64");
const auth = { authorization: `Bearer ${SECRET}` };

beforeAll(() => {
  process.env.PMS_INVITE_SECRET = SECRET;
  delete process.env.PMS_COURSE_SYNC_SECRET;
  process.env.SUPABASE_URL = SUPA;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
});
afterEach(() => vi.unstubAllGlobals());

type Call = { url: string; method: string; body: unknown };
function stubSupabase(handler: (c: Call) => unknown): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const c = { url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    const out = handler(c);
    return new Response(out === undefined ? "" : JSON.stringify(out), { status: 200 });
  });
  return calls;
}

const entry = (ref = "b1") => ({ ref, tag: "t1", wrapped_key: "AAAA", iv: "AAAAAAAAAAAAAAAA", ciphertext: "AAAA", course_day: "2027-01-12" });
const linkedProfile = [{ id: USER, course_sync_public_key: KEY, course_sync_code_expires_at: null, course_sync_linked_at: "2027-01-01T00:00:00Z" }];

describe("course sync helpers", () => {
  it("falls back to the invite secret and prefers its own", () => {
    expect(syncSecretOk(`Bearer ${SECRET}`)).toBe(true);
    expect(syncSecretOk("Bearer nope")).toBe(false);
    process.env.PMS_COURSE_SYNC_SECRET = "o".repeat(40);
    expect(syncSecretOk(`Bearer ${SECRET}`)).toBe(false);
    expect(syncSecretOk(`Bearer ${"o".repeat(40)}`)).toBe(true);
    delete process.env.PMS_COURSE_SYNC_SECRET;
  });

  it("reads codes however they are typed", () => {
    expect(normaliseLinkCode(" abcd-efgh 2345 ")).toBe("ABCDEFGH2345");
    expect(hashLinkCode("abcd-efgh-2345")).toBe(hashLinkCode("ABCDEFGH2345"));
  });

  it("rejects entries that are not plain ciphertext fields", () => {
    expect(cleanEntry(entry())).toEqual(entry());
    expect(cleanEntry({ ...entry(), ref: "a,b" })).toBeNull();
    expect(cleanEntry({ ...entry(), course_day: "12.01.2027" })).toBeNull();
    expect(cleanEntry({ ...entry(), ciphertext: "not base64!" })).toBeNull();
    expect(isRef("x".repeat(81))).toBe(false);
  });
});

describe("course sync routes", () => {
  it("refuses calls without the secret", async () => {
    const res = await putRoute(new NextRequest("https://api.test/api/course-sync/entries", { method: "PUT", body: "{}" }));
    expect(res.status).toBe(401);
  });

  it("redeems a code once and returns the key", async () => {
    const calls = stubSupabase((c) => {
      if (c.method === "GET") return [{ id: USER, course_sync_public_key: KEY, course_sync_code_expires_at: new Date(Date.now() + 60_000).toISOString(), course_sync_linked_at: null }];
      return [{ id: USER }];
    });
    const res = await linkRoute(new NextRequest("https://api.test/api/course-sync/link", { method: "POST", headers: auth, body: JSON.stringify({ code: "ABCD-EFGH-2345" }) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user_id: USER, public_key: KEY, key_fp: keyFingerprint(KEY) });
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain(`course_sync_code_hash=eq.${encodeURIComponent(hashLinkCode("ABCDEFGH2345"))}`);
    expect((patch.body as Record<string, unknown>).course_sync_code_hash).toBeNull();
  });

  it("answers 404 for an expired code", async () => {
    stubSupabase(() => [{ id: USER, course_sync_public_key: KEY, course_sync_code_expires_at: new Date(Date.now() - 1000).toISOString(), course_sync_linked_at: null }]);
    const res = await linkRoute(new NextRequest("https://api.test/api/course-sync/link", { method: "POST", headers: auth, body: JSON.stringify({ code: "ABCD-EFGH-2345" }) }));
    expect(res.status).toBe(404);
  });

  it("stores entries for a linked account and un-revokes them", async () => {
    const calls = stubSupabase((c) => (c.url.includes("/profiles?") ? linkedProfile : undefined));
    const res = await putRoute(new NextRequest("https://api.test/api/course-sync/entries", {
      method: "PUT", headers: auth, body: JSON.stringify({ user_id: USER, key_fp: keyFingerprint(KEY), entries: [entry("b1"), entry("b2")] }),
    }));
    expect(await res.json()).toEqual({ written: 2 });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toContain("on_conflict=user_id,ref");
    const rows = post.body as Record<string, unknown>[];
    expect(rows.map((r) => r.ref)).toEqual(["b1", "b2"]);
    expect(rows[0].revoked_at).toBeNull();
    expect(rows[0]).not.toHaveProperty("patient_id");
  });

  it("stores nothing when the account replaced its key or ended the connection", async () => {
    let calls = stubSupabase((c) => (c.url.includes("/profiles?") ? linkedProfile : undefined));
    let res = await putRoute(new NextRequest("https://api.test/api/course-sync/entries", {
      method: "PUT", headers: auth, body: JSON.stringify({ user_id: USER, key_fp: "other", entries: [entry()] }),
    }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("key_changed");
    expect(calls.some((c) => c.method === "POST")).toBe(false);

    calls = stubSupabase(() => [{ ...linkedProfile[0], course_sync_linked_at: null }]);
    res = await putRoute(new NextRequest("https://api.test/api/course-sync/entries", {
      method: "PUT", headers: auth, body: JSON.stringify({ user_id: USER, key_fp: keyFingerprint(KEY), entries: [entry()] }),
    }));
    expect((await res.json()).error).toBe("not_linked");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("lists entries without any content", async () => {
    stubSupabase((c) => {
      if (c.url.includes("/profiles?")) return linkedProfile;
      if (c.method === "GET") return [{ ref: "b1", tag: "t1", course_day: "2027-01-12", revoked_at: null, imported_at: "2027-01-02T00:00:00Z" }];
      return undefined;
    });
    const res = await listRoute(new NextRequest(`https://api.test/api/course-sync/entries?user_id=${USER}&from=2027-01-01`, { headers: auth }));
    expect(await res.json()).toEqual({ linked: true, key_fp: keyFingerprint(KEY), entries: [{ ref: "b1", tag: "t1", course_day: "2027-01-12", revoked: false, imported: true }] });
  });

  it("drops only never-imported entries when asked about an account that is not connected", async () => {
    const calls = stubSupabase((c) => (c.url.includes("/profiles?") ? [{ ...linkedProfile[0], course_sync_linked_at: null }] : undefined));
    const res = await listRoute(new NextRequest(`https://api.test/api/course-sync/entries?user_id=${USER}&from=2027-01-01`, { headers: auth }));
    expect(await res.json()).toEqual({ linked: false });
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain("course_day=gte.2027-01-01");
    expect(patch.url).toContain("imported_at=is.null");
    expect(patch.url).toContain("patient_id=is.null");
    expect(patch.body).toMatchObject({ ciphertext: null });
  });

  it("ends the link before it revokes, and fails loudly if the link cannot be ended", async () => {
    const calls = stubSupabase(() => undefined);
    const ok = await unlinkRoute(new NextRequest(`https://api.test/api/course-sync/link?user_id=${USER}&today=2027-01-01`, { method: "DELETE", headers: auth }));
    expect(ok.status).toBe(200);
    expect(calls.map((c) => c.url.split("/rest/v1/")[1].split("?")[0])).toEqual(["profiles", "course_patient_inbox"]);

    const failing: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => { failing.push(String(url)); return new Response("nope", { status: 500 }); });
    const bad = await unlinkRoute(new NextRequest(`https://api.test/api/course-sync/link?user_id=${USER}&today=2027-01-01`, { method: "DELETE", headers: auth }));
    expect(bad.status).toBe(503);
    expect(failing).toHaveLength(1);
  });

  it("shows the settings only to accounts admin.ephia.de knows as Dozent:in", async () => {
    const asked: { url: string; body: unknown; auth: string | null }[] = [];
    const stub = (opts: { confirmed?: boolean; eligible?: boolean; adminStatus?: number; id: string }) =>
      vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
        if (String(url).includes("/auth/v1/user")) {
          return new Response(JSON.stringify({ id: opts.id, email: "Dozentin@example.com", email_confirmed_at: opts.confirmed === false ? null : "2026-01-01T00:00:00Z" }), { status: 200 });
        }
        asked.push({ url: String(url), body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
        return new Response(JSON.stringify({ eligible: opts.eligible ?? false }), { status: opts.adminStatus ?? 200 });
      });
    const call = () => eligibilityRoute(new NextRequest("https://api.test/api/course-sync/eligibility", { headers: { authorization: "Bearer user-jwt", origin: "https://invoicing.ephia.de" } }));

    stub({ id: "u-yes", eligible: true });
    let res = await call();
    expect(await res.json()).toEqual({ eligible: true });
    expect(asked[0].url).toBe("https://admin.ephia.de/api/pms-link/eligible");
    expect(asked[0].body).toEqual({ email: "Dozentin@example.com" });
    expect(asked[0].auth).toBe(`Bearer ${SECRET}`);

    stub({ id: "u-no", eligible: false });
    expect(await (await call()).json()).toEqual({ eligible: false });

    // admin.ephia.de unreachable or failing: hidden, not open
    stub({ id: "u-down", eligible: true, adminStatus: 500 });
    expect(await (await call()).json()).toEqual({ eligible: false });

    // an unconfirmed address is nobody
    stub({ id: "u-unconfirmed", eligible: true, confirmed: false });
    res = await call();
    expect(res.status).toBe(401);

    vi.stubGlobal("fetch", async () => new Response("", { status: 401 }));
    expect((await eligibilityRoute(new NextRequest("https://api.test/api/course-sync/eligibility"))).status).toBe(401);
  });

  it("revokes by ref and drops the ciphertext", async () => {
    const calls = stubSupabase(() => undefined);
    const res = await revokeRoute(new NextRequest("https://api.test/api/course-sync/revoke", { method: "POST", headers: auth, body: JSON.stringify({ user_id: USER, refs: ["b1", "b2"] }) }));
    expect(res.status).toBe(200);
    expect(calls[0].url).toContain("ref=in.(b1,b2)");
    expect(calls[0].body).toMatchObject({ ciphertext: null, wrapped_key: null, iv: null });
    const bad = await revokeRoute(new NextRequest("https://api.test/api/course-sync/revoke", { method: "POST", headers: auth, body: JSON.stringify({ user_id: USER, refs: ["b1)", "x"] }) }));
    expect(bad.status).toBe(400);
  });
});
