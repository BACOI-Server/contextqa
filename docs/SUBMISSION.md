# Devpost submission — copy/paste text

Everything below is written to be pasted into the Codegeist 2026 submission form.
Language: English (required by the rules unless a translation is provided).

---

## Project name

ContextQA — documentation your agents can trust

## Elevator pitch (≤ 200 chars)

ContextQA scores Confluence pages and Jira issues for documentation quality and AI-readiness, and exposes that audit to AI agents through the Atlassian MCP server.

## Category

Apps for Business Teams

## Bonus prizes

- **Best app with Atlassian MCP** — the app's only module surface is one `rovo:mcp` module exposing 7 tools; it is usable from Rovo Studio agents and from third-party MCP clients at `https://mcp.atlassian.com/forge/<appId>`. An open-source `skill/SKILL.md` is included so external agents can adopt the tools with the right protocol.

## About the project

### Inspiration

Every team is now wiring AI agents into Jira and Confluence and asking them to "use our context".
We build GEO (AI-search) tooling in our day job, and the same failure keeps showing up: an agent
that reads a stale, ownerless, half-finished page does not stop — it answers confidently and
wrongly, and the team trusts it because it "read the docs".

The context is not missing. It is just not fit to be reasoned over. So before a Rovo agent ships an
answer derived from our knowledge base, someone should be able to ask *this specific page*: do you
state your answer up front, who owns you, when were you last true, what is unfinished, and would an
AI cite you correctly? That question had no tool. ContextQA is that tool, callable by the agent
itself.

### What it does

ContextQA is a Forge app whose single `rovo:mcp` module exposes seven read-only tools:

1. **`audit-confluence-page`** — scores one page 0–100 across six dimensions (answerability,
   structure, freshness & ownership, verifiability, AI citability, hygiene). Every finding quotes
   the page text that triggered it and gives an exact fix. It answers "is this safe for an AI agent
   to cite?" with evidence, not vibes.
2. **`scan-stale-pages`** — finds pages in a space untouched for N days, audits each, returns them
   worst-first with an average, and names the single page to fix first.
3. **`blind-page-compare`** — anonymises 2–4 pages into Candidate A/B/C/D (titles, authors, links
   and emails stripped), applies a fixed 7-dimension rubric with scoring anchors, computes metric
   pre-scores, and detects near-duplicates by shingle similarity. Document reviews stop favouring
   the author or the newest page.
4. **`score-blind-sheet`** — converts filled rubric scores into weighted totals and an explicit tie
   when two candidates are within 3%, instead of inventing a winner.
5. **`export-space-llms-txt`** — generates an `llms.txt` (llmstxt.org) index of a space: titles,
   canonical URLs, one-line summaries, ordered by quality, plus a "needs review before citing"
   section. This is the bridge from private Confluence to any external agent.
6. **`audit-jira-issue`** — scores an issue for context completeness (problem statement,
   reproducibility, acceptance criteria, links and decisions, ownership, freshness) and names the
   missing pieces an agent or a new teammate would need; flags "zombie" issues that are in progress
   for weeks with no comment.
7. **`find-confluence-page`** — resolves a page title to an id so the chain can start from what the
   user actually said.

All tools read as the invoking user (`asUser`), so an agent can never see content the person could
not open themselves. There is no write scope at all: the app cannot modify or delete anything.

### How we built it

- **Forge + `rovo:mcp`**: one module, 7 actions, Node 24 runtime, action descriptions written for
  tool selection (what it answers, when to call it, what it returns).
- **Deterministic engine, no LLM**: the scoring is rule-based over parsed Confluence storage format
  and Atlassian Document Format. That choice is the product: results are reproducible, every number
  traces back to a sentence in the page, there is nothing to hallucinate, and the app costs nothing
  to run (no Forge LLM credits, no egress — it is eligible for *Runs on Atlassian*).
- **Testable without a login**: the analysis lives in dependency-free modules; a mock Confluence/Jira
  over real HTTP exercises the transport; `node tools/simulate.js` prints a full agent transcript.
  44 tests, all passing.
- **Human-in-the-loop by design**: the blind protocol outputs the packet and the rubric, not a
  verdict; the mapping is returned separately so the judgement is published after the fact.

### Challenges we ran into

- **Manifest schema limits are real.** Rovo action descriptions are capped at 255 characters, and
  `rovo:mcp` accepts one module with at most 50 tools. Tool descriptions had to be rewritten three
  times to keep the trigger words ("stale", "safe to cite", "ready for an agent") inside 255 chars —
  which is also what makes tool selection work.
- **`route`-only product fetches.** Forge refuses dynamically built URLs, so the client emits
  validated request descriptors and the adapter owns the `route` literals; that also made the E2E
  mock possible.
- **Storage format is not HTML.** CDATA code blocks containing `<` broke early parsing; literal
  bodies are now parked behind placeholders before tag stripping. Korean/Japanese text also needed
  its own word counting so length heuristics are not skewed.
- **Scoring honesty.** The tempting move is to score "looks nice". We kept every dimension tied to a
  measurable property and added a test that an empty page cannot score well and a well-written page
  cannot be dragged down by formatting chatter.

### Accomplishments we are proud of

- It works on real content, not only fixtures: on our demo site the Confluence page *"Jira에서
  Confluence 시작하기"* scored **C (60/100)** with *Answerability 4/25* — the answer really does
  arrive after three screens of preamble — and Jira issue **MOBL-57** scored **D (22/100)** with the
  empty description and missing acceptance criteria named. Both were produced by a Rovo agent calling
  our MCP tools.
- A duplicate-runbook case returns "near-duplicate, 0.84 similarity" before anyone argues about which
  runbook is right.
- The llms.txt export turns a private space into something an external agent can actually navigate,
  including a list of pages that should *not* be cited yet.

### What we learned

- "Build with context" is really a data-quality problem wearing an AI hat. The highest-value agent
  tool we could ship is one that tells the agent when the context is not trustworthy.
- Tool descriptions are UX for machines: the 255-character limit forced us to say what the tool
  answers and when to call it, and that made the agent pick the right tool first time.
- Blind comparison is cheap to implement and changes the conversation: people argue about the rubric
  instead of about who wrote it.

### What's next

- Page through large spaces with the v2 spaces/pages API instead of capped CQL searches.
- A "context health" dashboard for a space, and a scheduled audit that opens a Jira task when a
  cited page degrades.
- More Teamwork Graph awareness: use goals/decisions connected to a page as extra evidence.
- Marketplace listing with a free tier once the Preview `rovo:mcp` module reaches GA.

## Built with

Atlassian Forge · `rovo:mcp` (Atlassian MCP server) · Rovo Studio agents · Confluence REST API v2 ·
Jira REST API v3 · Atlassian Document Format · Node.js 24 · JavaScript (ES modules, zero runtime
dependencies) · node:test · GitHub Actions-free local test rig with a mock Atlassian API

## Try it out / testing instructions

- Install link: *(paste the link from `docs/install-link.md`)*
- Demo site used during development: <https://one-atlas-gqpa.atlassian.net>
- App id: `66acda13-438e-42bf-98d0-e7e4bd4dab2d`
- Step-by-step judge instructions: `docs/TESTING.md` in the repository.

Install the app on a Confluence + Jira Cloud site where you are a site admin, then in Rovo:
*Ask Rovo → agent selector → Create agent → start from blank → Tools → Add tools → Connected apps →
ContextQA*, add the tools, publish, and ask:

> "Audit the page <title> — is it safe for an AI agent to cite?"

## Demo video

<https://youtu.be/Z-OHvEg69gk> — *ContextQA — documentation your agents can trust (Codegeist 2026)*,
3:44, public on YouTube. Captions are published in **English, Korean, Japanese, Spanish, Simplified
Chinese, French and German** (the same 65 cues, matching the burned-in English captions), each with a
localized title and description. Chapter timestamps are in the video description; the script is in
`docs/VIDEO-SCRIPT.md`.

## Repository

<https://github.com/BACOI-Server/contextqa> — MIT licensed, full source, judge docs in `docs/`.
