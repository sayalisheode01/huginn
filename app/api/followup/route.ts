import type { NextRequest } from "next/server";
import { hasAnthropicKey } from "@/lib/config";
import { answerFollowup } from "@/lib/followup";
import { json, visitorFrom } from "@/lib/http";
import type { Level } from "@/lib/prompts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { pathId?: string; cardIndex?: number; question?: string; level?: Level };
  const question = (b.question ?? "").trim().slice(0, 300);
  if (!b.pathId || question.length < 3) return json({ error: "Ask a question about this card." }, 400);
  if (!hasAnthropicKey()) return json({ error: "Add ANTHROPIC_API_KEY to .env.local to answer follow-ups.", code: "setup" }, 503);
  try {
    const answer = await answerFollowup(b.pathId, Number(b.cardIndex ?? 0), question, { visitor: visitorFrom(req), level: b.level });
    return json(answer);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Couldn't answer that." }, 500);
  }
}
