> Snapshot from early December 2026, kept for history. For current decisions and results, see the [case study](https://sayalisheode01.github.io/huginn/) and the README.

# Build Status

## v1 beta (2 Dec 2026): full pipeline, runs locally

**Built**
- Next.js app, laptop-first with a phone layout: ask screen, personalized "Just happened" with settings, live progress while a path builds, reader with card list, cited cards, sources panel showing the exact passage behind a claim, inline follow-up answers, recap, feedback, recent history, shareable `?path=` links.
- Pipeline: plan → Exa retrieval (company sources first, allowlisted outlets, unknown sites excluded) → passage splitting and BM25 ranking → Claude writes structured cards with passage citations → code checks (citations exist, numbers appear in the cited passage) → verification pass (second Claude call) → unsupported claims removed.
- Conflict handling: disagreements listed on the "Still unclear" card with both citations.
- Follow-ups answered only from the path's saved passages; "can't answer" instead of guessing.
- "Just happened" job: Exa search on company domains, Claude labels kind and importance, top paths pre-built and cached.
- Logging of every run and step (tokens, cost, time) in SQLite; dashboard at `/admin` with SQL summaries and the source review queue (human approval).
- "How it works" page with live numbers from the logs and the latest eval results.
- Evals: 5-question golden set (v0), claim support from verifier verdicts, key-point coverage via LLM-as-judge (Sonnet), primary-source share, cost, time; Haiku vs Sonnet; optional baseline with Claude's built-in web search; claims CSV for hand-checking the judge.
- MCP server (stdio) with `catch_me_up`, `just_happened`, `ask_followup`.
- Guardrails: per-visitor and global daily limits, 24-hour cache, anonymous visitor IDs.
- Test mode (`HUGINN_MOCK=1`): fake search and model replies for testing without keys.

**Verified (in Claude's cloud workspace, test mode only)**
- 5 unit tests pass (source vetting, number checks, citation checks, ranking).
- TypeScript check and production build pass.
- Full pipeline end to end in test mode: an invented claim and a claim citing a missing passage were both removed; cached paths are served; follow-ups, feedback, source approval and the daily job work.
- MCP server tested with a real MCP client: lists 3 tools, all 3 calls return results.
- Eval runner completes and writes results.
- Screenshots at 1366px and 390px: no horizontal overflow; follow-up answer appears under its card.

**Not verified yet**
- Nothing has run against the real Claude or Exa APIs (the cloud workspace can't reach Exa and has no keys). Prompts, schemas and real cost/latency are untested.
- Not tested on a real phone, or in Claude Desktop.
- Golden set key points were written by Claude and need a human review.

## Known issues and fixes
- Cached paths never reached the browser (the "done" event wasn't sent on a cache hit). Found in testing, fixed.
- Follow-up answers rendered below all cards, far from the card asked about. Fixed: answers now open under their card.
- Chat box overflowed at phone width (input's built-in minimum width). Fixed.
- Earlier prototype: buttons cut off on phones (`box-sizing`), and a pre-filled question box read as a heading. Fixed.
- Node's built-in SQLite prints an "experimental" warning. Harmless.

## Findings from the prototype (portfolio material)
- Only 3 of 19 sources found by hand were primary. Retrieval must rank company sources first; the pipeline now guarantees each primary source's best passage is considered.
- Cross-vendor benchmarks aren't comparable; "Still unclear" is now a required card.
- "Why it matters" is interpretation, labeled "Huginn's read", and the verifier judges it as interpretation.

## Next
1. First live run on the Mac: `npm run doctor`, a few real questions, `npm run just-happened`.
2. Fix whatever the live run exposes (prompts, schema, cost).
3. Review the golden set, run `npm run eval -- --baseline`, hand-check ~20 judge verdicts.
4. Decide writer model from the eval results.
5. Connect Claude Desktop via MCP.
6. Deploy to Vercel (hosted database needed), then ~5 testers.
