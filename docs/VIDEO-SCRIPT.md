# Demo video script (target 4:20, hard limit 5:00)

Rules: under 5 minutes, public on YouTube, must show the project actually working, no third-party
music or trademarks you do not have rights to. Record at 1080p or higher, 16:9. Speak English, or
provide English subtitles.

Nothing needs to be "acted": every screen below is the app running on a real Confluence/Jira site.

---

## 0:00–0:20 — Hook (screen: a Rovo answer citing a bad page)

**Say:**
"Teams are handing their Jira and Confluence context to AI agents. But look at this page: no answer
up front, nobody owns it, last touched in 2023, 'TBD' still in the middle. An agent reading this
doesn't fail — it answers confidently, and the team believes it. Before Rovo can ship with
confidence, someone has to check the context. That's ContextQA."

**Show:** the "old checkout notes" style page (or any stale page on the demo site), scrolled slowly.

## 0:20–0:45 — What it is

**Say:**
"ContextQA is a Forge app with one `rovo:mcp` module — seven read-only tools that any Rovo agent or
third-party MCP client can call. It scores documentation quality and AI-readiness, and tells the
agent exactly what is missing and how to fix it. It runs entirely on Atlassian, makes no model calls,
and stores nothing."

**Show:** the agent's tool list in Rovo Studio (seven ContextQA tools with their descriptions).

## 0:45–1:35 — Confluence page audit (main demo)

**Show:** Rovo chat, agent "ContextQA Doc Auditor".
**Prompt (type it on screen):**
> Audit the Confluence page "Jira에서 Confluence 시작하기" — is it safe for an AI agent to cite? Give me the grade and the top three fixes.

**Say (while it answers):**
"The agent first resolves the page, then calls `audit-confluence-page`. Six dimensions, a hundred
points: answerability, structure, freshness and ownership, verifiability, AI citability, hygiene."

**Point at the answer:**
"Grade C, sixty out of a hundred — and the weakest dimension is answerability, four out of twenty-five,
because the answer only arrives after three screens of preamble. Each finding quotes the text that
triggered it, and each fix is specific: move the decision into the first paragraph, add an owner line,
link the source."

## 1:35–2:05 — Space scan and llms.txt

**Prompt:**
> Which pages in space ENG are out of date?

**Say:** "`scan-stale-pages` audits pages nobody has touched in N days and ranks them worst-first, so
a team knows which one to fix before the release — not a list of two hundred pages."

**Prompt:**
> Now export that space as llms.txt.

**Say:** "`export-space-llms-txt` turns a private space into an index an external agent can navigate:
titles, canonical URLs, one-line summaries, ordered by quality, with a 'needs review before citing'
section. This is how private knowledge becomes usable context without exposing the wrong page."

## 2:05–2:50 — Blind comparison (the ZeroLabel part)

**Prompt:**
> Are these two key-rotation runbooks the same thing? 345678 and 456789

**Say:** "Two runbooks, same content, different owners. The app strips identity — titles, authors,
links, emails — and returns Candidate A and B with a fixed rubric, plus a duplicate check. Similarity
zero point eight four: near-duplicate. Dashboards are not the problem; knowing which one is real is."

**Show:** the `near-duplicate` line and the rubric, then a filled score sheet producing a winner
(or an explicit tie).

## 2:50–3:30 — Jira issue audit

**Prompt:**
> Audit Jira issue MOBL-57. Is it ready for an AI agent to pick up?

**Say:** "Same idea for the unit of work. The description is empty, there are no acceptance criteria,
the summary is one word. Grade D, twenty-two out of a hundred. An agent asked to 'finish this ticket'
would have invented the requirements — now it can say what is missing instead. Notice it is read-only:
there is no write scope in the app at all."

## 3:30–4:00 — How it is built / why it is trustworthy

**Show:** terminal — `npm test` finishing 44/44, then `forge lint` with no issues.
**Say:**
"Forty-four tests, including an end-to-end run against a mock Confluence and Jira over real HTTP, so
the scoring and the transport are verified without a login. The scoring is deterministic — no LLM —
which means the same page always scores the same, every number traces to a sentence in the page, and
the app is eligible for Runs on Atlassian. No egress, no storage, no cost."

## 4:00–4:20 — Close

**Say:**
"ContextQA answers the question every agent should ask before it answers for you: is this context
worth trusting — and if not, what exactly is missing? Install it from the link below, add the tools
to any Rovo agent, and give your agents documentation they can actually stand on."

**Show:** the install page and the repository URL.

---

## Recording checklist

- [ ] Public YouTube upload, title "ContextQA — documentation your agents can trust (Codegeist 2026)"
- [ ] Under 5:00 (aim 4:20). Judges are not required to watch past 5:00.
- [ ] Clicks visible; type prompts on screen rather than pasting, so the flow is legible.
- [ ] No other company's logos or music. Blur/avoid unrelated notifications.
- [ ] Add the install link and repo link in the video description.
