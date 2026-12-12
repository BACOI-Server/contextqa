---
name: contextqa
description: Audit Confluence pages and Jira issues for documentation quality and AI-readiness through the ContextQA Atlassian MCP tools. Use when a user asks whether a Confluence page is up to date, trustworthy, or safe for an AI to cite; which pages in a space are stale; whether two documents duplicate or contradict each other; for an unbiased (blind) comparison of documents; to export a space as llms.txt; or whether a Jira issue carries enough context for an agent or a new teammate to act on.
---

# ContextQA skill

ContextQA is an Atlassian Forge app that exposes seven read-only tools through the Atlassian MCP
server (`rovo:mcp`). This file is for a third-party agent (Claude, Cursor, Rovo, any MCP client) that
has the tools connected.

## Ground rules

- **Read-only.** There is no edit, comment, transition or delete tool. Never promise the user that
  ContextQA will fix a page.
- **Scores are 0–100 with a letter grade** (A ≥ 85, B ≥ 70, C ≥ 55, D below) and are deterministic:
  the same page and date always give the same score. Quote the numbers exactly.
- **Every finding carries evidence and a fix.** When you report, quote the evidence line — that is
  what makes the grade defensible.
- **Never invent a page id.** If the user gives a title, call `find-confluence-page` first.

## Tools

### `find-confluence-page` { spaceKey, title }
Resolves a page title fragment to `{ pageId, title, url }` inside one space.

### `audit-confluence-page` { pageId }
Returns `{ score, grade, summary, dimensions[], findings[], topFixes[], stats }` where each dimension
is one of: answerability (25), structure (15), freshness & ownership (20), verifiability (15),
AI citability (15), hygiene & duplication (10). `findings[].severity` is `critical | warning | info`;
each has `code`, `message`, `evidence`, `fix`.

Reporting shape that works well:
1. One line: grade, score, weakest dimension.
2. The two or three `critical` findings with their evidence quote.
3. `topFixes` as a numbered list the owner can act on.
4. The page link.

### `scan-stale-pages` { spaceKey, staleDays = 180, limit = 10 }
Returns pages not updated within `staleDays`, worst-first, with `average`, per-page `score`, `grade`,
`ageDays`, `criticalCount` and `topFixes`, plus the CQL used and a `nextStep`. Use it when the user
asks what is out of date rather than about one page.

### `blind-page-compare` { pageIds (2–4 ids, comma separated), focus?, includeMapping? = true }
Returns anonymised `Candidate A/B/C/D` packets (no titles, authors, spaces, ids, emails, links), a
7-dimension rubric with 1/3/5 anchors and weights, deterministic `metricPrescore`, and
`duplicateRisk[{ pair, similarity, verdict }]`.

Protocol — follow it, do not skip it:
1. Score **every** rubric dimension for **every** candidate, 1–5, with one evidence quote each.
2. Do not try to infer the author, team, product or date. If you recognise a candidate, say so and
   ask for a re-blind instead of scoring.
3. Pass the scores to `score-blind-sheet` to get weighted totals, a ranking and any tie.
4. Only after that, reveal `mapping` (label → page) and publish the verdict.

### `score-blind-sheet` { scores }
`scores` is a JSON object: `{"Candidate A": {"clarity": 4, "specificity": 5, ...}, ...}`. Returns
`totals`, `ranking`, `winner` (null when tied) and `tie`. Totals within 3% are reported as a tie by
design — report the tie to the user rather than picking a favourite.

### `export-space-llms-txt` { spaceKey, maxPages = 20, includeScores = true, includeFullText = false }
Returns `llmsTxt` (llmstxt.org format): H1 = space name, blockquote summary, `## Pages` ordered by
quality with `- [Title](url) (grade X): one-line summary`, `## Needs review before citing`, `## Notes`.
Give the user the document; do not summarise it away, they usually want to save it.

### `audit-jira-issue` { issueKey }
Returns `{ score, grade, summaryLine, findings[], topFixes[] }` for context completeness: problem
statement (25), reproducibility (20), acceptance criteria (20), links and decisions (15),
ownership/state (10), freshness (10). Also flags `zombie-in-progress` (in progress, stale, no
comments) and `placeholder` (TBD/TODO left in the description).

## Failure handling

- `{"ok": false, "error": {"code": "forbidden"}}` — the invoking user cannot read that content.
  Say so plainly; do not retry with another id.
- `{"ok": false, "error": {"code": "not_found"}}` — wrong id or wrong space. Resolve the title again.
- `{"ok": false, "error": {"code": "bad_input"}}` — an input is missing or malformed (pageId must be
  numeric, issueKey must look like `ABC-123`, 2–4 page ids for a comparison).

## Do not

- Do not ask ContextQA to change content; it cannot, and the app has no write scope.
- Do not present a deterministic score as an AI judgement, or a rubric score as an objective fact
  about content quality beyond documentation craft.
- Do not compare more than four candidates in one call; split them into rounds.
