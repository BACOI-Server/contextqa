# Testing guide for judges

ContextQA is read-only. It never modifies your content; you can uninstall it at any time.

## 1. Install (about 1 minute)

1. Open the install link from `docs/install-link.md` (also in the Devpost submission).
2. Sign in as a **site admin** of a Confluence + Jira Cloud site.
   A free site is enough (atlassian.com/try). If you also want Rovo tools, Rovo must be active on
   the site — the app installs either way.
3. Choose Confluence and Jira and approve the four read scopes:
   `read:page:confluence`, `read:space:confluence`, `search:confluence`, `read:jira-work`.

Nothing else to configure: no API keys, no external service, no credentials.

## 2. Add the tools to an agent

**In Jira or Confluence:**

1. Select **Ask Rovo** (top bar) → agent selector → **Create agent**.
2. Choose **start from blank** (skip the AI builder).
3. In the agent form, find **Tools → Add tools**, scroll to **Connected apps → ContextQA**.
4. Add the tools you want (all seven is fine). Give the agent a name, for example *Doc Auditor*.
5. **Publish**, then open a chat with the agent.

Suggested agent instructions (paste into the agent's Instructions field):

> You are a documentation quality auditor. Use find-confluence-page to resolve a page title to an
> id, then audit-confluence-page. Report the grade, the weakest dimension, and the top three fixes
> with the evidence quoted from the page. Use audit-jira-issue for Jira issues and blind-page-compare
> for comparisons. Never edit content.

## 3. Try these prompts

| Prompt | Expected |
| --- | --- |
| `Audit the page "<a real page title>" — is it safe for an AI agent to cite?` | Grade + score, weakest dimension, findings with quoted evidence, top fixes |
| `Which pages in space <KEY> are out of date?` | Pages older than 180 days by default, worst-first, with an average score |
| `Compare pages <id1> and <id2> blind and tell me if they duplicate each other` | Candidate A/B packets with identity stripped, rubric, similarity verdict |
| `Export space <KEY> as llms.txt` | An `llms.txt` document with titles, URLs, summaries, quality order |
| `Is <PROJ-123> ready for an agent to pick up?` | Context-completeness grade with missing description / acceptance criteria / links |

To find a page id: open the page; the URL contains `/pages/<id>/`. Or just use the title and let
`find-confluence-page` resolve it.

## 4. Optional: a third-party MCP client

A site admin enables external exposure in **Atlassian Administration → Apps → Sites → your site →
Connected apps → ContextQA → turn on the tools**. Then connect a client to

```
https://mcp.atlassian.com/forge/66acda13-438e-42bf-98d0-e7e4bd4dab2d
```

and approve the OAuth consent for the site. `skill/SKILL.md` in the repository describes the tools
and the intended protocol for such an agent.

## 5. If something does not work

| Symptom | Cause / fix |
| --- | --- |
| Tools do not appear under *Connected apps* | The app is installed on the other product only. Install it on both Jira and Confluence from the install link. |
| "The app or user lacks permission for this content" | The invoking user cannot read that page/issue. This is intended — the app runs as the user. |
| Rovo Studio is not available | Rovo is not active on the site. The app still works from any MCP client; or try a site where Rovo is active. |
| Scan returns fewer pages than expected | Each call audits at most 25 pages (one API call per page). Raise `limit`, or lower `staleDays`. |

## 6. What is verified, and what is not

Verified on 12 Dec 2026 on a Forge demo site (Atlassian-hosted, seeded data):

- `forge lint`: no issues; manifest valid against the Forge manifest schema.
- 44 automated tests passing, including an end-to-end run against a mock Confluence/Jira API.
- Production deployment installed on Confluence and Jira.
- Live Rovo agent calls: Confluence page audit → C (60/100); Jira issue audit → D (22/100).

Not yet exercised live: `scan-stale-pages` and `export-space-llms-txt` on a large space (their logic
is covered by tests, but the live calls were run only on a small space); third-party MCP client
connection (requires a site admin to enable external exposure, which we did not enable on the demo
site). If you hit a problem in either, it is a bug — please note it in the Devpost comments.
