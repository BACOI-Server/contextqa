ContextQA — local transcript (mock Confluence/Jira, no Atlassian login needed)
Site: mock-site.atlassian.net  Space: ENG  Clock: 2026-12-12

────────────────────────────────────────────────────────────────────────
User → agent: "Which of our checkout docs can I trust? The latency page keeps coming up in AI answers."
────────────────────────────────────────────────────────────────────────
tool find_confluence_page {spaceKey:"ENG", title:"latency"} → pageId 123456 · https://mock-site.atlassian.net/wiki/spaces/ENG/pages/123456/Checkout+latency+budget
tool audit_confluence_page {pageId:"123456"} → Grade A (92/100). Weakest dimension: AI citability (GEO) 12/15.
   Answerability              22/25
   Structure                  15/15
   Freshness & ownership      20/20
   Verifiability              13/15
   AI citability (GEO)        12/15
   Hygiene & duplication risk 10/10
   top fix: Link the parent epic/spec and related decision pages.

────────────────────────────────────────────────────────────────────────
User → agent: "What else in ENG is rotting?"
────────────────────────────────────────────────────────────────────────
tool scan_stale_pages {spaceKey:"ENG", staleDays:30} → 2 page(s), average 41/100
    19/100 D  1340d  old checkout notes 2023-04-11
    63/100 C  39d  Runbook: rotating the payment provider key (v2 copy)
   → Fix the lowest page first: "old checkout notes 2023-04-11" (19/100). Then re-run this scan to show the delta.

────────────────────────────────────────────────────────────────────────
User → agent: "Are the two key-rotation runbooks the same thing?"
────────────────────────────────────────────────────────────────────────
tool blind_page_compare {pageIds:"345678,456789"} → 2 anonymised packets
   Candidate A: 129 words, 4 headings, placeholders 0
   Candidate B: 131 words, 4 headings, placeholders 0
   duplicate check: Candidate A ↔ Candidate B similarity 0.84 → near-duplicate

────────────────────────────────────────────────────────────────────────
Agent fills the rubric (scores shown here for the demo), then:
────────────────────────────────────────────────────────────────────────
tool score_blind_sheet → winner Candidate A ({"Candidate A":4.063,"Candidate B":3.313})
   unblind: Candidate A = "Runbook: rotating the payment provider key" · Candidate B = "Runbook: rotating the payment provider key (v2 copy)"

────────────────────────────────────────────────────────────────────────
User → agent: "Give me an llms.txt for ENG so our agents can read the space."
────────────────────────────────────────────────────────────────────────
tool export_space_llms_txt {spaceKey:"ENG"} → 4 pages
   │ # Engineering
   │ 
   │ > Engineering runbooks, decisions and specs.
   │ 
   │ Space home: https://mock-site.atlassian.net/wiki/spaces/ENG
   │ Quality: average 59/100 across 4 pages; lowest: "old checkout notes 2023-04-11" 19/100
   │ 
   │ ## Pages
   │ 
   │ - [Checkout latency budget](https://mock-site.atlassian.net/wiki/spaces/ENG/pages/123456/Checkout+latency+budget) (grade A): Decision (2026-11-18): checkout p95 must stay under 800 ms at 3x peak.
   │ - [Runbook: rotating the payment provider key](https://mock-site.atlassian.net/wiki/spaces/ENG/pages/345678/Runbook+rotating+the+payment+provider+key) (grade C): Rotate the provider key every 90 days by creating a new key in the provider console, promoting it in payment-config, and revoking the old one after 24 hours.
   │ - [Runbook: rotating the payment provider key (v2 copy)](https://mock-site.atlassian.net/wiki/spaces/ENG/pages/456789/Runbook+v2+copy) (grade C): Rotate the provider key every 90 days by creating a new key in the provider console, promoting it in payment-config, and revoking the old one after 24 hours.

────────────────────────────────────────────────────────────────────────
User → agent: "Is PAY-412 ready for an agent to pick up?"
────────────────────────────────────────────────────────────────────────
tool audit_jira_issue {issueKey:"PAY-412"} → Grade A (95/100) for PAY-412; 0 fix(es) before an agent can act on it reliably.
tool audit_jira_issue {issueKey:"PAY-455"} → Grade D (0/100) for PAY-455; 11 fix(es) before an agent can act on it reliably.
   [critical] State the actual symptom or outcome in the summary.
   [critical] Add: current behaviour, expected behaviour, who is affected, and how often.
   [critical] Add numbered steps: entry point, action, observed result.

────────────────────────────────────────────────────────────────────────
Done. Every number above came from page content and metadata, with no model call and no egress.
────────────────────────────────────────────────────────────────────────
