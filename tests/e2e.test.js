/**
 * End-to-end: HTTP mock of Confluence/Jira -> transport adapter -> Atlassian
 * client -> tool operation -> JSON output an agent would receive.
 * This is the closest local equivalent of the deployed tool call.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockAtlassian, createFetchAdapter } from './mock-atlassian.js';
import { createAtlassianClient, ApiError } from '../src/api/atlassian.js';
import {
  auditConfluencePage,
  scanStalePages,
  blindPageCompare,
  exportSpaceLlmsTxt,
  auditJiraIssue,
  findConfluencePage,
  scoreBlindComparison,
} from '../src/tools/operations.js';

const NOW = new Date('2026-12-12T03:00:00.000Z');

async function withServer(t) {
  const mock = await createMockAtlassian().start();
  const calls = [];
  const client = createAtlassianClient({ fetchJson: createFetchAdapter(mock.fetchBase, { log: (line) => calls.push(line) }) });
  t.after(() => mock.stop());
  return { client, calls };
}

test('audit_confluence_page end-to-end', async (t) => {
  const { client, calls } = await withServer(t);
  const out = await auditConfluencePage({ pageId: '123456' }, { client, now: NOW });
  assert.equal(out.ok, true);
  assert.equal(out.tool, 'audit_confluence_page');
  assert.equal(out.grade, 'A');
  assert.equal(out.page.url, 'https://mock-site.atlassian.net/wiki/spaces/ENG/pages/123456/Checkout+latency+budget');
  assert.equal(out.dimensions.length, 6);
  assert.ok(out.stats.words > 100);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^confluence\.page -> .*\/wiki\/api\/v2\/pages\/123456\?body-format=storage$/);
  assert.doesNotThrow(() => JSON.stringify(out));
});

test('audit_confluence_page rejects a non-numeric id before calling the API', async (t) => {
  const { client, calls } = await withServer(t);
  await assert.rejects(() => auditConfluencePage({ pageId: '../admin' }, { client, now: NOW }), (error) => error.code === 'bad_input');
  assert.equal(calls.length, 0);
});

test('audit_confluence_page surfaces a 404 as a not_found error', async (t) => {
  const { client } = await withServer(t);
  await assert.rejects(() => auditConfluencePage({ pageId: '999999' }, { client, now: NOW }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'not_found');
    return true;
  });
});

test('scan_stale_pages ranks the oldest page worst and reports the CQL used', async (t) => {
  const { client } = await withServer(t);
  const out = await scanStalePages({ spaceKey: 'ENG', staleDays: 30, limit: 5 }, { client, now: NOW });
  assert.equal(out.ok, true);
  assert.match(out.cql, /space = "ENG"/);
  assert.match(out.cql, /lastmodified <= "2026-11-12"/);
  assert.equal(out.found, 2, `found ${out.found}: ${JSON.stringify(out.pages)}`);
  const first = out.pages[0];
  assert.equal(first.title, 'old checkout notes 2023-04-11');
  assert.ok(first.criticalCount >= 2);
  assert.ok(out.average >= 0 && out.average <= 100);
});

test('blind_page_compare returns anonymised packets plus duplicate risk', async (t) => {
  const { client, calls } = await withServer(t);
  const out = await blindPageCompare({ pageIds: '345678, 456789' }, { client, now: NOW });
  assert.equal(out.ok, true);
  assert.equal(out.candidates.length, 2);
  assert.equal(calls.length, 2);
  assert.equal(out.duplicateRisk[0].verdict, 'near-duplicate');
  assert.equal(out.mapping.length, 2);
  assert.ok(!JSON.stringify(out.candidates).includes('Runbook: rotating'));
});

test('score_blind_sheet completes the blind protocol', async () => {
  const out = await scoreBlindComparison({
    scores: JSON.stringify({
      'Candidate A': { answerability: 5, clarity: 5, specificity: 4, verifiability: 4, completeness: 5, freshness: 5, navigability: 5 },
      'Candidate B': { answerability: 2, clarity: 3, specificity: 2, verifiability: 2, completeness: 2, freshness: 3, navigability: 3 },
    }),
  });
  assert.equal(out.ok, true);
  assert.equal(out.winner, 'Candidate A');
});

test('export_space_llms_txt builds the file from live pages', async (t) => {
  const { client } = await withServer(t);
  const out = await exportSpaceLlmsTxt({ spaceKey: 'ENG', maxPages: 4 }, { client, now: NOW });
  assert.equal(out.ok, true);
  assert.equal(out.space.name, 'Engineering');
  assert.equal(out.pageCount, 4);
  assert.ok(out.llmsTxt.startsWith('# Engineering'));
  assert.match(out.llmsTxt, /- \[Checkout latency budget\]\(https:\/\/mock-site\.atlassian\.net\/wiki\/spaces\/ENG\/pages\/123456/);
  const pageSection = out.llmsTxt.slice(out.llmsTxt.indexOf('## Pages'));
  assert.ok(pageSection.indexOf('Checkout latency budget') < pageSection.indexOf('old checkout notes'));
});

test('audit_jira_issue end-to-end, and a bad issue scores low', async (t) => {
  const { client } = await withServer(t);
  const good = await auditJiraIssue({ issueKey: 'pay-412' }, { client, now: NOW });
  assert.equal(good.ok, true);
  assert.equal(good.issueKey, 'PAY-412');
  assert.ok(good.score >= 80, `score ${good.score}`);

  const bad = await auditJiraIssue({ issueKey: 'PAY-455' }, { client, now: NOW });
  assert.equal(bad.grade, 'D');
  assert.ok(bad.findings.some((f) => f.code === 'no-ac'));
});

test('find_confluence_page resolves a title to an id for chaining', async (t) => {
  const { client } = await withServer(t);
  const found = await findConfluencePage({ spaceKey: 'ENG', title: 'latency' }, { client, now: NOW });
  assert.equal(found.pageId, '123456');
  const audit = await auditConfluencePage({ pageId: found.pageId }, { client, now: NOW });
  assert.equal(audit.grade, 'A');
});

test('missing required input is a bad_input error, not a crash', async (t) => {
  const { client } = await withServer(t);
  await assert.rejects(() => auditConfluencePage({}, { client, now: NOW }), (error) => error.code === 'bad_input');
  await assert.rejects(() => auditJiraIssue({ issueKey: 'not-a-key' }, { client, now: NOW }), (error) => error.code === 'bad_input');
});

test('space that does not exist is reported clearly', async (t) => {
  const { client } = await withServer(t);
  await assert.rejects(() => exportSpaceLlmsTxt({ spaceKey: 'NOPE' }, { client, now: NOW }), (error) => error.code === 'not_found');
});
