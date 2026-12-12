# Architecture

## Request flow

```
Rovo agent / external MCP client
        │  tool call (JSON input)
        ▼
rovo:mcp module  ──►  action (key, inputs, actionVerb GET)
                        │
                        ▼
                  function (nodejs24.x, src/index.js)
                        │  payload, context = { client, now }
                        ▼
            tools/operations.js  ──►  lib/*  (pure, deterministic)
                        │
                        ▼
            api/atlassian.js  ──►  api/forge-adapter.js
                        │              api.asUser().requestConfluence(route`…`)
                        ▼              api.asUser().requestJira(route`…`)
             Confluence REST v2 / Jira REST v3, as the invoking user
```

Two deliberate splits:

1. **Transport vs. analysis.** `lib/` never fetches anything, so the whole scoring model is
   testable in milliseconds without a login; `tests/e2e.test.js` then exercises the real HTTP path
   against a mock of the two REST APIs.
2. **Request descriptors, not URLs.** Forge requires product fetch paths to be built with the
   `route` tagged template (interpolated values are encoded, path traversal is blocked). So the
   client emits a small validated descriptor (`{ endpoint: 'confluence.page', pageId }`) and the
   Forge adapter owns the `route` literal. Tests inject a fetch adapter that turns the same
   descriptor into a URL.

`asUser()` (not `asApp()`) is used everywhere: a tool invoked by a person can only read what that
person can read. That is both the safe default and what makes the app acceptable in a security
review.

## Scoring model (page audit)

Six dimensions, 100 points. Each dimension is computed from measurable properties of the page, and
every finding carries the page text that triggered it plus a fix.

| Dimension | Max | Signals |
| --- | --- | --- |
| Answerability | 25 | Summary/TL;DR heading, decision or answer in the first blocks, callout macro, list, explicit status line |
| Structure | 15 | H1 + ≥2 H2, heading depth ≤3, average sentence length, list/table presence |
| Freshness & ownership | 20 | Age of `version.createdAt` (90/180/365-day steps), owner signal, revision count, "last reviewed" line |
| Verifiability | 15 | External links, References section, descriptive link text, links to other pages |
| AI citability (GEO) | 15 | Title length and stability, question-shaped headings, FAQ, definitions, short sentences, key-fact list |
| Hygiene & duplication | 10 | Placeholder markers (TBD/TODO), unmarked deprecated pages, copy-style titles, repeated headings |

Grade: A ≥ 85, B ≥ 70, C ≥ 55, D below.

Why these weights: the failure that matters for agent-assisted work is a *confident wrong answer*,
so "does the page state its answer up front" and "is it still true / owned by someone" carry the
most weight. Formatting polish alone cannot reach an A.

### Determinism and honesty

- No randomness, no model call, no timezone drift (`now` is injected).
- An unknown signal scores zero and produces an explicit finding — the app never invents a fact
  about the page.
- Findings map to exactly one dimension, so `sum(dimension scores) == total` is asserted in tests.

## Blind comparison (ZeroLabel)

The comparison tool exists because documentation reviews drift toward the author, the team, or the
newest page. `blind-page-compare` returns:

- `Candidate A/B/C/D` packets: body text with title lines, emails, @mentions and links redacted;
  no author, space, page id, or title in the payload.
- A 7-dimension rubric (weights 16 total) with 1/3/5 anchors per dimension, plus a tie rule
  (weighted totals within 3% are reported as a tie, not forced into a winner).
- Deterministic metric pre-scores where a number is defensible (sentence length, specifics per 100
  words, external links, placeholders, freshness, heading density). Judgement dimensions stay for
  the human or the agent to fill.
- Jaccard similarity over 5-word shingles → `distinct` / `heavy overlap` / `near-duplicate`.

`score-blind-sheet` then converts a filled rubric into weighted totals, a ranking, and the explicit
tie. The label→page mapping is returned separately so the verdict can be published after judging.

## llms.txt export

`llmstxt.org` gives agents a curated map of a site instead of raw HTML. Confluence is the opposite of
crawlable for third-party agents, so `export-space-llms-txt` produces:

```
# Engineering
> <space description>

Space home: …
Quality: average 59/100 across 4 pages; lowest: "old checkout notes" 19/100

## Pages
- [Checkout latency budget](https://…/pages/123456) (grade A): Decision (2026-11-18): checkout p95 must stay under 800 ms…
…
## Needs review before citing
- [old checkout notes](https://…/pages/234567): grade D, Add a Summary section with the answer.
```

Pages are ordered by quality so the most reliable context is first, and the weak ones are listed
explicitly — an agent that reads this knows what to trust.

## Jira issue audit

`audit-jira-issue` parses Atlassian Document Format (paragraphs, lists, headings, code, links,
mentions) and scores: problem statement (25), reproducibility (20), acceptance criteria (20), links
and decisions (15), ownership/state (10), freshness (10). It also flags "zombie" issues — in progress
for weeks with no comment — and placeholders left in the description.

## Cost and platform footprint

- No Forge LLM, no external egress, no storage, no scheduled triggers → nothing to bill.
- Scopes: `read:page:confluence`, `read:space:confluence`, `search:confluence`, `read:jira-work`.
  No write scope exists, so the app cannot modify or delete content even if asked.
- Eligible for **Runs on Atlassian** (confirmed on deploy).

## Known limits

- `scan-stale-pages` and `export-space-llms-txt` fetch page bodies one by one (N+1 calls) and are
  capped at 25 / 50 pages per call to stay inside Forge function time limits.
- CQL search is used for listing; a space with more than ~100 pages needs repeated calls with a
  narrower cutoff. Production would page through the v2 spaces/pages API instead.
- Scores are heuristics about *documentation*, not about whether the content is strategically right.
- Rovo external MCP exposure (`mcp.atlassian.com/forge/<appId>`) must be enabled by a site admin;
  the Rovo Studio path needs nothing beyond the app install.
