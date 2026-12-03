import { listTopics } from "@/lib/justHappened";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json({ topics: listTopics(60) });
}
