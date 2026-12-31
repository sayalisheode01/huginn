# Huginn

**Get up to speed on what just happened in AI, in a few minutes.**

Ask a question like *"What did Anthropic just release, and how does it compare with OpenAI?"* Huginn reads company announcements and trusted outlets, then builds a short path of 4–5 cards. Every claim links to the exact passage it came from. Ask a follow-up about any card without losing your place.

Named after Odin's raven Huginn ("Thought"), who flies out each day and reports back what happened.

**[Read the case study →](https://sayalisheode01.github.io/huginn/)** Strategy, discovery, build and evals, in 17 slides plus an appendix.

> **Status: v1, runs on your own computer (not hosted yet).** Tested against the live APIs with a 13-question golden dataset; results below.

## What it shows (AI concepts, and where they live)

| Concept | In Huginn | Code |
|---|---|---|
| **RAG** | Search → split pages into passages → rank (BM25, primary sources boosted) → Claude writes only from those passages, citing one per claim | `lib/pipeline.ts`, `lib/passages.ts` |
| **Grounded citations** | Code rejects missing citations and numbers that don't appear in the cited passage; a second Claude call fact-checks every claim and removes unsupported ones | `lib/checks.ts`, `verifyAndPrune` in `lib/pipeline.ts` |
| **Source vetting** | Tier 1 (company sources) and Tier 2 (trusted outlets, independent evaluators) rank first; the rest of the open web is Tier 3, ranked lower and labelled "Web"; social media, forums and video sites are blocked | `lib/sources.ts` |
| **Conflict handling** | Disagreements are listed, never silently resolved; company sources win only for facts the company controls | prompt in `lib/prompts.ts`, UI in the "Still unclear" card |
| **Orchestration** | Plan → retrieve → rank → write → check → verify, streamed live to the UI | `lib/pipeline.ts` |
| **Structured outputs** | Every Claude call returns JSON validated against a schema | `lib/llm.ts`, `lib/prompts.ts` |
| **Human approval** | Unknown sites go to a review queue; they only count after you approve them | `/admin`, `app/api/admin/domains` |
| **MCP** | Huginn runs as an MCP server, so Claude Desktop or Claude Code can call it | `mcp/server.ts` |
| **Evals** | Golden question set; claim support, key-point coverage (LLM-as-judge), primary-source share, cost, time; Haiku vs Sonnet; baseline vs Claude's built-in web search | `evals/` |
| **Observability + SQL** | Every step logged with tokens, cost and time to SQLite; dashboard runs SQL over the logs | `lib/db.ts`, `lib/stats.ts`, `/admin` |
| **Guardrails** | Per-visitor and global daily limits, 24-hour cache, anonymous visitor IDs | `lib/guard.ts` |

## Results (final eval, 13 questions, 19 Dec 2026)

| | Huginn (Haiku 5.5) | Huginn (Sonnet 5.5) | Plain Claude + web search |
|---|---|---|---|
| Key facts included (AI grader) | 75% | 75% | 79% |
| Exact facts (checked by code) | 21 of 23 | 21 of 23 | 19 of 23 |
| Claims backed by a source | 84% | 74% | no per-claim sources |
| Unexplained jargon per answer | 11 | not measured | 15 |
| Cost per answer | $0.042 | $0.115 | $0.019 |
| Time per answer | 46 s | 47 s | 8 s |

Haiku is the default: it passed the bars (no made-up facts, 80%+ of claims sourced, 75%+ of key facts) at about a third of Sonnet's cost. Caveats: one run (run-to-run noise was 10–15 points), and the AI grader hasn't been hand-checked yet.

## Run it on your Mac

You need **Node.js 22.13 or newer** (`node -v` to check; install from nodejs.org if needed), an **Anthropic API key** and a free **Exa API key**.

```bash
cd ~/Claude/huginn
npm install
cp .env.example .env.local      # then open .env.local and paste your two keys
npm run doctor                  # checks Node, keys and both APIs
npm run dev                     # open http://localhost:3000
```

Fill the "Just happened" list (run whenever you like; daily is ideal):

```bash
npm run just-happened           # last 30 days, pre-builds the top 3 paths
```

Try it without keys or cost (fake data, clearly labeled):

```bash
HUGINN_MOCK=1 HUGINN_DB_PATH=data/test.db npm run dev
```

## Evals

```bash
npm run eval                            # Haiku vs Sonnet on all golden questions
npm run eval -- --limit 2 --baseline    # quick run, plus Claude's built-in web search as a baseline
```

Results go to `evals/results/` and show on the **How it works** page. A CSV of every claim verdict is saved so you can hand-check the judge on a sample.

A full run (13 questions, Haiku and Sonnet, plus the plain-Claude baseline and judging) costs about $2. Use `--only` to rerun single questions for a few cents.

## Use Huginn from Claude Desktop (MCP)

Add this to Claude Desktop's config (Settings → Developer → Edit Config), then restart Claude Desktop:

```json
{
  "mcpServers": {
    "huginn": {
      "command": "/Users/YOUR_NAME/Claude/huginn/node_modules/.bin/tsx",
      "args": ["/Users/YOUR_NAME/Claude/huginn/mcp/server.ts"]
    }
  }
}
```

(Replace YOUR_NAME with your Mac username, and change the paths if Huginn lives somewhere else. The server finds its keys and database on its own.) Then ask Claude: *"Use Huginn to catch me up on OpenAI's latest model."*

## Other scripts

| Command | What it does |
|---|---|
| `npm test` | Unit tests for source vetting, citation checks and ranking |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build |

## Project docs

- [Case study](https://sayalisheode01.github.io/huginn/) ([PDF](https://sayalisheode01.github.io/huginn/huginn-case-study.pdf)): the current story, decisions and results
- [docs/decisions-log.md](docs/decisions-log.md) and [docs/build-status.md](docs/build-status.md): early-December snapshots, kept for history
- [prototype/index.html](prototype/index.html): the earlier clickable prototype

## Security

API keys live only in `.env.local` on your machine (and later in hosting environment variables). They are never committed. Please don't enter personal or confidential information in questions.


## Copyright

© 2026 Sayali Sheode. All rights reserved.

This code is not licensed for reuse. You may view it on GitHub, but you may not copy, modify or redistribute it without written permission.
