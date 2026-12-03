# Build Status

## Prototype (Nov 2026)

**What it is:** a clickable, phone-first prototype of one learning path: "What did Anthropic just release, and how does it compare with its other models and OpenAI's?"

**Built and working**
- Home ask screen with a question box.
- Personalized "Just happened" list with a settings screen (companies, kinds of news, sources, time window, level). Ranks a hand-collected sample of 7 topics live; each topic shows why it's listed.
- 8-card vertical path with a one-time swipe hint and a "You're caught up" recap.
- Bottom chat dock with 1–3 suggested questions per card; answers open over the card with "Back to step N."
- Sources panel tagging each source as Primary (company) or Coverage.
- Recent history on the device: last 10 paths, resume at the step reached, clear history.

**Mocked, not implemented**
- Path content was researched and written by hand with web search, not generated.
- Follow-up answers are canned. Typed questions show "Live in v1."
- The "level" setting is stored but doesn't change the writing yet.
- Feedback buttons don't send anything.

**Verified**
- Script syntax check passes.
- Headless Chrome screenshots at phone width (390px): home, settings, path, answer and recent views render without clipping.
- Not yet tested on a real phone.

## Known issues and fixes
- Early versions cut off buttons and clipped text on phones. Cause: missing `box-sizing: border-box`, so padding was added on top of 100% sizes. Fixed. Lesson: screenshot at phone width before every publish.
- A pre-filled question box read as a heading, so users couldn't find where to type. Now empty with a placeholder.

## Findings from building the prototype
- Only 3 of 19 sources found were primary (company announcements or docs). Search results are dominated by coverage sites, so retrieval must rank primary sources first, or "validated sources" won't hold.
- One primary doc surfaced only in a German edition. Language handling is a real retrieval issue.
- Benchmarks across vendors aren't like-for-like (each company runs its own tests). A "What's still unclear" card is needed on every path.
- "Why it matters" cards are interpretation, so they carry a "Huginn's read" label and need their own eval rule.

## Next
1. Deploy the prototype (Vercel).
2. Live path generation: retrieval (Exa) + Claude Haiku 5.5 writing structured, cited cards.
3. Logging (free Postgres).
4. Evals: golden set of 5, growing to ~20 questions.
5. Guardrails (rate limits, caps, caching), then share with ~5 testers.
