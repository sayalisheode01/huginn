// Huginn as an MCP server: lets Claude Desktop or Claude Code call Huginn as a tool.
// Runs locally over stdio. See README for the Claude Desktop config.
import "../lib/loadEnv";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { generatePath, getPath } from "../lib/pipeline";
import { answerFollowup } from "../lib/followup";
import { listTopics } from "../lib/justHappened";
import type { LearningPath } from "../lib/types";

// stdout carries the MCP protocol, so any logging must go to stderr.
console.log = (...a: unknown[]) => console.error(...a);

function toMarkdown(p: LearningPath) {
  const num = new Map(p.sources.map((s, i) => [s.id, i + 1]));
  const cite = (ids: string[]) => {
    const srcs = [...new Set(ids.map((id) => p.passages.find((x) => x.id === id)?.sourceId).filter(Boolean) as string[])];
    return srcs.length ? " " + srcs.map((s) => `[${num.get(s)}]`).join("") : "";
  };
  const cards = p.cards
    .map((c, i) => `### ${i + 1}. ${c.heading}${c.disagreement ? " (sources disagree)" : ""}\n**${c.lede}**${cite(c.lede_passage_ids)}\n${c.points.map((pt) => `- ${pt.text}${cite(pt.passage_ids)}${pt.synthesis ? " _(Huginn's read)_" : ""}`).join("\n")}`)
    .join("\n\n");
  const sources = p.sources.map((s, i) => `${i + 1}. [${s.title}](${s.url}) · ${s.label} · ${s.tier === 1 ? "primary" : "coverage"}${s.publishedDate ? " · " + s.publishedDate.slice(0, 10) : ""}`).join("\n");
  return `# ${p.title}\n\n${cards}\n\n**Remember:** ${p.recap.join(" ")}\n\n**Sources**\n${sources}\n\n_Path ID: ${p.id} · ${p.meta.checkedClaims} claims checked, ${p.meta.removedClaims} removed · $${p.meta.costUsd.toFixed(4)}_`;
}

const server = new McpServer({ name: "huginn", version: "0.1.0" });

server.registerTool(
  "catch_me_up",
  {
    title: "Catch me up",
    description:
      "Build a short, cited learning path on a recent AI development (models, products, pricing, policy). Uses company announcements and trusted outlets only; every claim cites its source. Takes 30–60 seconds.",
    inputSchema: {
      question: z.string().min(5).describe("What to get up to speed on, e.g. 'What did OpenAI release this week?'"),
      level: z.enum(["new", "mid", "tech"]).optional().describe("Reader level: new to AI, mid-level PM, or technical PM"),
    },
  },
  async ({ question, level }) => {
    const p = await generatePath(question, { level: level ?? "new", visitor: "mcp" });
    if (p.status === "insufficient_sources" && !p.cards.length)
      return { content: [{ type: "text", text: "Huginn couldn't find enough trusted sources to answer this, and it doesn't guess." }] };
    return { content: [{ type: "text", text: toMarkdown(p) }] };
  },
);

server.registerTool(
  "just_happened",
  {
    title: "Just happened",
    description: "List recent AI announcements Huginn is tracking, ranked by importance. Each has a question you can pass to catch_me_up.",
    inputSchema: {
      company: z.enum(["Anthropic", "OpenAI", "Google", "Open models"]).optional(),
      days: z.number().int().min(1).max(60).optional(),
    },
  },
  async ({ company, days }) => {
    const topics = listTopics(days ?? 30).filter((t) => !company || t.company === company).slice(0, 15);
    if (!topics.length) return { content: [{ type: "text", text: "No topics yet. Run `npm run just-happened` in the Huginn folder." }] };
    const text = topics
      .map((t) => `- **${t.title}** (${t.company}, ${["", "minor", "notable", "major"][t.importance]}, ${t.published?.slice(0, 10) ?? "date unknown"})\n  Ask: "${t.question}"\n  Source: ${t.url}`)
      .join("\n");
    return { content: [{ type: "text", text }] };
  },
);

server.registerTool(
  "ask_followup",
  {
    title: "Ask a follow-up",
    description: "Ask a follow-up question about one card of a path built by catch_me_up. Answers only from that path's sources.",
    inputSchema: {
      path_id: z.string().describe("The Path ID shown at the end of a catch_me_up result"),
      card: z.number().int().min(1).describe("Card number, starting at 1"),
      question: z.string().min(3),
    },
  },
  async ({ path_id, card, question }) => {
    const p = getPath(path_id);
    if (!p) return { content: [{ type: "text", text: "That path wasn't found." }], isError: true };
    const a = await answerFollowup(path_id, card - 1, question, { visitor: "mcp" });
    if (!a.can_answer) return { content: [{ type: "text", text: "This path's sources don't answer that. Try catch_me_up with the question instead." }] };
    const num = new Map(p.sources.map((s, i) => [s.id, i + 1]));
    const text = a.points
      .map((pt) => {
        const srcs = [...new Set(pt.passage_ids.map((id) => p.passages.find((x) => x.id === id)?.sourceId).filter(Boolean) as string[])];
        return `- ${pt.text} ${srcs.map((s) => `[${num.get(s)}] ${p.sources.find((x) => x.id === s)?.url}`).join(" ")}`;
      })
      .join("\n");
    return { content: [{ type: "text", text }] };
  },
);

server
  .connect(new StdioServerTransport())
  .then(() => console.error("Huginn MCP server running (stdio)."))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
