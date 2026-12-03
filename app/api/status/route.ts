import { config, hasAnthropicKey, hasExaKey } from "@/lib/config";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({ anthropic: hasAnthropicKey(), exa: hasExaKey(), writerModel: config.writerModel(), verify: config.verify });
}
