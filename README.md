# ContextQA

**Documentation quality and AI-readiness audits for Confluence and Jira, exposed to AI agents through the Atlassian MCP server (`rovo:mcp`).**

Ships as **7 MCP tools plus a ready-to-install Rovo agent** built for **Atlassian Codegeist 2026 — "Build with context. Ship with confidence."**
Category: *Apps for Business Teams* · Bonus prizes: *Best app with Atlassian MCP* (`rovo:mcp`) and
*Best Agents* (`rovo:agent` packaging the same actions as a published agent).

- Install link: see [`docs/install-link.md`](docs/install-link.md)
- 한국어 요약: [`docs/한국어-요약.md`](docs/한국어-요약.md)
- Live demo site (seeded demo data): <https://one-atlas-gqpa.atlassian.net>
- App id: `66acda13-438e-42bf-98d0-e7e4bd4dab2d`

---

## The problem

Teams now hand context to agents. Jira and Confluence are where that context lives, but most of it
is not fit to be reasoned over: pages without an answer up front, no owner, unseen for two years,
"TBD" left in the middle, three near-identical runbooks, issues whose description is empty.

An agent that reads bad context does not fail loudly — it answers confidently and wrongly. Before
Rovo or an external MCP client can "ship with confidence", someone has to be able to say *which
page is safe to cite, and what exactly is missing*. ContextQA is that check, as a tool an agent can
call, on the pages and issues it is about to use.

## What it does

Seven tools, all read-only, all deterministic (no LLM call, no external network):

| Tool | What it answers |
| --- | --- |
| `audit-confluence-page` | Is this page good enough to share / safe for an agent to cite? Score 0–100 across six dimensions, each finding with an evidence quote and an exact fix. |
| `scan-stale-pages` | Which pages in this space are rotting? Pages older than N days, audited worst-first with an average score. |
| `blind-page-compare` | Which of these 2–4 pages is better — judged without knowing who wrote them? Identity stripped, fixed rubric, duplicate/overlap similarity. |
| `score-blind-sheet` | Turn filled rubric scores into weighted totals, a ranking, and an honest tie when the two are within 3%. |
| `export-space-llms-txt` | Give me an `llms.txt` for this space so agents can consume our knowledge base (titles, canonical URLs, summaries, quality order). |
| `audit-jira-issue` | Is this issue ready for an agent or a new teammate to pick up? Context completeness across problem, repro, acceptance criteria, links, ownership, freshness. |
| `find-confluence-page` | Resolve a page title to an id so the chain above can start from what the user actually said. |

Scoring is rule-based on purpose: the same page always scores the same, every finding can be
checked against the page text, and the app runs entirely on Atlassian's infrastructure — it is
eligible for **Runs on Atlassian** and costs nothing to operate (no model calls, no egress).

## How it is built

- **Atlassian Forge**, Node 24 runtime: one `rovo:mcp` module with 7 actions → 7 MCP tools, plus a
  `rovo:agent` module ("ContextQA Auditor") so the app arrives with a usable agent, not just tools.
- Calls Confluence REST v2 / Jira REST v3 **as the invoking user** (`api.asUser()`), so an agent
  can never read a page the person could not open themselves.
- Pure JS analysis engine (`src/lib/`) with no dependencies: storage-format parser → six-dimension
  audit, blind rubric, `llms.txt` builder, ADF-aware issue audit.
- Tested without an Atlassian login: 44 tests, including an end-to-end run through a mock
  Confluence/Jira over real HTTP (`tests/mock-atlassian.js`) and a scripted agent transcript
  (`node tools/simulate.js`).

```
src/
  index.js               Forge entry: 7 exported action handlers
  api/atlassian.js       REST client (request descriptors, not raw URLs)
  api/forge-adapter.js   route``-built product fetches using asUser()
  lib/storage-text.js    Confluence storage format -> structured text
  lib/audit.js           6-dimension page audit (answerability, structure,
                         freshness & ownership, verifiability, AI citability, hygiene)
  lib/blind.js           ZeroLabel-style blind comparison + weighted scoring
  lib/llms-txt.js        llms.txt / llms-full.txt for a space
  lib/jira-audit.js      ADF parsing + issue context-completeness audit
  tools/operations.js    the 7 tool operations, JSON in / JSON out
tests/                   44 tests (unit + mock-API end-to-end)
skill/SKILL.md           open-source skill file for third-party MCP agents
docs/                    architecture, submission text, demo script, test guide
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the scoring model and the request flow.

## Try it

1. Open the install link on a Confluence or Jira Cloud site where you are a site admin.
2. In Jira or Confluence, open **Rovo → Create agent** (or add the tools to an existing agent):
   *Tools → Connected apps → ContextQA* → add the tools.
3. Ask:

   > *"Audit the page 'Checkout latency budget' — is it safe for an AI agent to cite?"*
   > *"Which pages in space ENG are out of date?"*
   > *"Is PAY-412 ready for an agent to pick up?"*
   > *"Give me an llms.txt for space ENG."*

   Or connect the tools to a third-party MCP client at
   `https://mcp.atlassian.com/forge/66acda13-438e-42bf-98d0-e7e4bd4dab2d`
   (a site admin enables exposure in *Atlassian Administration → Apps → Connected apps*).

Detailed judge instructions, expected results and troubleshooting: [`docs/TESTING.md`](docs/TESTING.md).

## Verification (12 Dec 2026)

- `forge lint`: **0 issues**; manifest valid against the Forge manifest schema.
- `npm test`: **44/44 passing** (page audit, blind rubric, llms.txt, ADF issue audit, mock-API E2E).
- Deployed to production (v2.1.0, with the `rovo:agent` module) and installed on Confluence + Jira
  on a Forge demo site.
- Live via Rovo (not mocked):
  - Confluence page `4423912` → **Grade C (60/100)**, weakest dimension *Answerability 4/25*,
    evidence quoted from the page, three fixes returned.
  - Jira issue `MOBL-57` → **Grade D (22/100)** with the missing description, acceptance criteria,
    summary specificity and links named.

## License

MIT — see [LICENSE](LICENSE). The `skill/SKILL.md` file may be used by third-party MCP agents.
