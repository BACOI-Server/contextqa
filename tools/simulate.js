#!/usr/bin/env node
/**
 * Local agent transcript: runs the same tool functions the rovo:mcp module
 * exposes, against a mock Confluence/Jira, and prints what an agent would see.
 * Used for the demo recording and as a regression check of the whole path.
 *
 *   node tools/simulate.js            # full transcript
 *   node tools/simulate.js --json     # machine-readable result of every call
 */
import { createMockAtlassian, createFetchAdapter } from '../tests/mock-atlassian.js';
import { createAtlassianClient } from '../src/api/atlassian.js';
import {
  auditConfluencePage,
  scanStalePages,
  blindPageCompare,
  scoreBlindComparison,
  exportSpaceLlmsTxt,
  auditJiraIssue,
  findConfluencePage,
} from '../src/tools/operations.js';

const NOW = new Date('2026-12-12T03:00:00.000Z');
const json = process.argv.includes('--json');
const out = [];
const say = (line = '') => { out.push(line); if (!json) console.log(line); };

const mock = await createMockAtlassian().start();
const client = createAtlassianClient({ fetchJson: createFetchAdapter(mock.fetchBase) });
const ctx = { client, now: NOW };

function heading(text) {
  say(`\n${'─'.repeat(72)}\n${text}\n${'─'.repeat(72)}`);
}

try {
  say('ContextQA — local transcript (mock Confluence/Jira, no Atlassian login needed)');
  say('Site: mock-site.atlassian.net  Space: ENG  Clock: 2026-12-12');

  heading('User → agent: "Which of our checkout docs can I trust? The latency page keeps coming up in AI answers."');
  const found = await findConfluencePage({ spaceKey: 'ENG', title: 'latency' }, ctx);
  say(`tool find_confluence_page {spaceKey:"ENG", title:"latency"} → pageId ${found.pageId} · ${found.url}`);

  const audit = await auditConfluencePage({ pageId: found.pageId }, ctx);
  say(`tool audit_confluence_page {pageId:"${found.pageId}"} → ${audit.summary}`);
  for (const dim of audit.dimensions) say(`   ${dim.label.padEnd(26)} ${String(dim.score).padStart(2)}/${dim.max}`);
  say(`   top fix: ${audit.topFixes[0]?.fix ?? 'none'}`);

  heading('User → agent: "What else in ENG is rotting?"');
  const scan = await scanStalePages({ spaceKey: 'ENG', staleDays: 30, limit: 5 }, ctx);
  say(`tool scan_stale_pages {spaceKey:"ENG", staleDays:30} → ${scan.found} page(s), average ${scan.average}/100`);
  for (const page of scan.pages) {
    if (page.error) { say(`   ! ${page.title}: ${page.error}`); continue; }
    say(`   ${String(page.score).padStart(3)}/100 ${page.grade}  ${page.ageDays}d  ${page.title}`);
  }
  say(`   → ${scan.nextStep}`);

  heading('User → agent: "Are the two key-rotation runbooks the same thing?"');
  const blind = await blindPageCompare({ pageIds: '345678,456789' }, ctx);
  say(`tool blind_page_compare {pageIds:"345678,456789"} → ${blind.candidates.length} anonymised packets`);
  for (const packet of blind.candidates) {
    say(`   ${packet.label}: ${packet.facts.words} words, ${packet.facts.headings} headings, placeholders ${packet.facts.placeholders}`);
  }
  const dup = blind.duplicateRisk[0];
  say(`   duplicate check: ${dup.pair} similarity ${dup.similarity} → ${dup.verdict}`);

  heading('Agent fills the rubric (scores shown here for the demo), then:');
  const scored = await scoreBlindComparison({
    scores: {
      'Candidate A': { answerability: 5, clarity: 5, specificity: 4, verifiability: 2, completeness: 4, freshness: 5, navigability: 4 },
      'Candidate B': { answerability: 4, clarity: 4, specificity: 3, verifiability: 2, completeness: 3, freshness: 4, navigability: 4 },
    },
  });
  say(`tool score_blind_sheet → winner ${scored.winner ?? 'tie'} (${JSON.stringify(scored.totals)})`);
  say(`   unblind: ${blind.mapping.map((m) => `${m.label} = "${m.title}"`).join(' · ')}`);

  heading('User → agent: "Give me an llms.txt for ENG so our agents can read the space."');
  const llms = await exportSpaceLlmsTxt({ spaceKey: 'ENG', maxPages: 4 }, ctx);
  say(`tool export_space_llms_txt {spaceKey:"ENG"} → ${llms.pageCount} pages`);
  for (const line of llms.llmsTxt.split('\n').slice(0, 12)) say(`   │ ${line}`);

  heading('User → agent: "Is PAY-412 ready for an agent to pick up?"');
  const issue = await auditJiraIssue({ issueKey: 'PAY-412' }, ctx);
  say(`tool audit_jira_issue {issueKey:"PAY-412"} → ${issue.summaryLine}`);
  for (const fix of issue.topFixes.slice(0, 3)) say(`   [${fix.severity}] ${fix.fix}`);

  const badIssue = await auditJiraIssue({ issueKey: 'PAY-455' }, ctx);
  say(`tool audit_jira_issue {issueKey:"PAY-455"} → ${badIssue.summaryLine}`);
  for (const fix of badIssue.topFixes.slice(0, 3)) say(`   [${fix.severity}] ${fix.fix}`);

  heading('Done. Every number above came from page content and metadata, with no model call and no egress.');
} finally {
  await mock.stop();
}

if (json) {
  console.log(JSON.stringify(out, null, 2));
}
