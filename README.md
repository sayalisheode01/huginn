# Huginn

**Get up to speed on what just happened in AI, in a few swipes.**

Huginn turns a question like *"What did Anthropic just release, and how does it compare?"* into a short path of 6–8 cards you swipe through. Every claim cites its source, and you can ask about any card without losing your place.

Named after Odin's raven Huginn ("Thought"), who flies out each day and reports back what happened.

> **Status: clickable prototype.** One path (Claude Fable 5.2, Nov 2026) was researched and written by hand to test the format. Live generation for any question is the next build step. See [docs/build-status.md](docs/build-status.md).

## Try the prototype

Open `index.html` in a browser, or use the hosted link once deployment is set up.

- **Home:** type a question, or pick a topic from *Just happened*.
- **Customize:** choose companies, kinds of news, sources and time window. Topics re-rank instantly.
- **Path:** swipe up through the cards. Tap a suggested question in the bottom bar for a short, cited answer.
- **Recent:** resume a path where you left off (saved on your device only).

## What's real vs. mocked

| Part | Status |
|---|---|
| Card format, swipe path, chat dock, settings, history | Working in the prototype |
| Card content and sources | Real sources, written by hand (not generated) |
| "Just happened" list | Hand-collected sample of 7 topics, ranked live by your settings |
| Answers to typed questions | Not live yet |
| Retrieval, generation, evals, logging | Planned (below) |

## Planned architecture (v1)

- **Retrieve:** free search API (Exa) biased toward primary sources such as company blogs, docs and model cards. Fetch full pages.
- **Generate:** Claude (Haiku 5.5 by default) writes the path as structured cards with a citation per claim.
- **Follow-ups:** answered from the same path's saved sources, so answers stay grounded.
- **Just happened:** daily job reads company RSS feeds; Claude labels kind and importance; results are cached for everyone.
- **Evals:** golden question set, citation-support checks (LLM-as-judge, spot-checked by hand), coverage, length, cost and latency. Runs in GitHub Actions on every change.
- **Benchmark:** compare against Claude's built-in web search on the same questions.
- **Hosting:** Vercel free plan (keeps API keys server-side). Logs in a free Postgres tier.

## Decisions and trade-offs

The full decision trail, including what was rejected and why, is in [docs/decisions-log.md](docs/decisions-log.md).

## Security

- API keys live only in hosting environment variables and CI secrets, never in this repo.
- Please don't enter personal or confidential information in questions.
