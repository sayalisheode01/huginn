import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { json, visitorFrom } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { pathId?: string; rating?: string };
  if (!b.pathId || !["yes", "partly", "no"].includes(b.rating ?? "")) return json({ error: "Bad feedback" }, 400);
  getDb().prepare("insert into feedback (path_id, rating, visitor) values (?,?,?)").run(b.pathId, b.rating!, visitorFrom(req));
  return json({ ok: true });
}
