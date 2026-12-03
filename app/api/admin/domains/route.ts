import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { isAdmin, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Human approval: a new domain only becomes a trusted (Tier 2) source after you approve it.
export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return json({ error: "Not allowed" }, 403);
  const b = (await req.json().catch(() => ({}))) as { domain?: string; decision?: string };
  if (!b.domain || !["approved", "rejected", "pending"].includes(b.decision ?? "")) return json({ error: "Bad request" }, 400);
  getDb().prepare("update domains set status = ?, decided_at = datetime('now') where domain = ?").run(b.decision!, b.domain);
  return json({ ok: true });
}
