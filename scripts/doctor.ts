// Quick setup check: keys present, both APIs reachable, database writable.
// Never prints the keys themselves.
import "../lib/loadEnv";
import Anthropic from "@anthropic-ai/sdk";
import { getDb } from "../lib/db";
import { exaSearch } from "../lib/exa";

async function main() {
  const ok = (m: string) => console.log("✓ " + m);
  const bad = (m: string) => { console.log("✗ " + m); process.exitCode = 1; };
  const major = Number(process.versions.node.split(".")[0]);
  const minor = Number(process.versions.node.split(".")[1]);
  major > 22 || (major === 22 && minor >= 13) ? ok(`Node ${process.versions.node}`) : bad(`Node ${process.versions.node}: need 22.13 or newer`);
  try { getDb().prepare("select 1").get(); ok("Database ready (data/huginn.db)"); } catch (e) { bad("Database: " + (e as Error).message); }
  if (!process.env.ANTHROPIC_API_KEY) bad("ANTHROPIC_API_KEY missing in .env.local");
  else {
    try {
      const r = await new Anthropic().messages.create({ model: "claude-haiku-5-5", max_tokens: 5, messages: [{ role: "user", content: "Say ok" }] });
      ok(`Claude API works (claude-haiku-5-5, ${r.usage.input_tokens + r.usage.output_tokens} tokens used)`);
    } catch (e) { bad("Claude API: " + (e as Error).message.slice(0, 160)); }
  }
  if (!process.env.EXA_API_KEY) bad("EXA_API_KEY missing in .env.local");
  else {
    try {
      const r = await exaSearch({ query: "Anthropic news", numResults: 1, includeDomains: ["anthropic.com"], text: false });
      ok(`Exa search works (${r.results.length} result, $${r.costUsd.toFixed(4)})`);
    } catch (e) { bad("Exa: " + (e as Error).message.slice(0, 160)); }
  }
  console.log(process.exitCode ? "\nFix the items marked ✗, then run npm run doctor again." : "\nAll set. Run npm run dev and open http://localhost:3000");
}
main();
