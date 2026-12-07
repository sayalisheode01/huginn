import type { NextRequest } from "next/server";
import { config, hasAnthropicKey, hasExaKey, MODEL_ALIASES, type ModelId } from "@/lib/config";
import { findCachedPath, generatePath, getPath } from "@/lib/pipeline";
import { checkLimits } from "@/lib/guard";
import { getDb } from "@/lib/db";
import { json, visitorFrom } from "@/lib/http";
import type { Level } from "@/lib/prompts";
import type { ProgressEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return json({ error: "Missing id" }, 400);
  const path = getPath(id);
  return path ? json(path) : json({ error: "Path not found" }, 404);
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { question?: string; level?: Level; topicUrl?: string; model?: string };
  const question = (body.question ?? "").trim().slice(0, 400);
  if (question.length < 5) return json({ error: "Ask a question of at least a few words." }, 400);
  const level: Level = body.level === "new" || body.level === "tech" ? body.level : "mid";
  const writerModel = (body.model && MODEL_ALIASES[body.model]) as ModelId | undefined;
  const visitor = visitorFrom(req);

  // A topic from "Just happened" may already have a pre-built path.
  if (body.topicUrl) {
    const row = getDb().prepare("select path_id from topics where url = ?").get(body.topicUrl) as { path_id: string | null } | undefined;
    const pre = row?.path_id ? getPath(row.path_id) : null;
    if (pre) return stream(async (emit) => emit({ type: "done", path: { ...pre, meta: { ...pre.meta, cached: true } } }));
  }
  const cached = findCachedPath(question, writerModel ?? config.writerModel());
  if (!cached) {
    if (!hasAnthropicKey() || !hasExaKey())
      return json({ error: "Huginn isn't set up yet: add ANTHROPIC_API_KEY and EXA_API_KEY to .env.local, then restart.", code: "setup" }, 503);
    const limit = checkLimits(visitor);
    if (!limit.ok) return json({ error: limit.reason, code: "limited" }, 429);
  }
  return stream(async (emit) => {
    await generatePath(question, { visitor, level, writerModel, onProgress: emit });
  });
}

function stream(run: (emit: (e: ProgressEvent) => void) => Promise<void>) {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const emit = (e: ProgressEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        await run(emit);
      } catch (err) {
        emit({ type: "error", message: friendly(err), runId: (err as { runId?: string }).runId });
      }
      controller.close();
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}

function friendly(err: unknown) {
  const m = err instanceof Error ? err.message : String(err);
  if (/401|authentication|invalid x-api-key/i.test(m)) return "An API key was rejected. Check the keys in .env.local.";
  if (/credit|billing|spend/i.test(m)) return "The Anthropic account is out of credit or hit its spend limit.";
  if (/429|rate/i.test(m)) return "Too many requests right now. Try again in a minute.";
  return "Something went wrong while building the path: " + m.slice(0, 160);
}
