import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { auditIssue, adfToText } from '../src/lib/jira-audit.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const issue = (name) => JSON.parse(readFileSync(path.join(here, 'fixtures', name), 'utf8'));
const NOW = new Date('2026-12-12T03:00:00.000Z');

test('converts ADF to readable text including lists and links', () => {
  const text = adfToText(issue('jira-issue-good.json').fields.description);
  assert.match(text, /During flash sales/);
  assert.match(text, /- Enable the flash-sale load profile/);
  assert.match(text, /Acceptance criteria/);
  assert.match(text, /https:\/\/example\.atlassian\.net\/wiki/);
});

test('complete issue scores high', () => {
  const result = auditIssue(issue('jira-issue-good.json'), { now: NOW });
  assert.ok(result.score >= 80, `score ${result.score}: ${JSON.stringify(result.findings)}`);
  assert.ok(['A', 'B'].includes(result.grade));
  assert.equal(result.issueKey, 'PAY-412');
  assert.ok(result.findings.filter((f) => f.severity === 'critical').length === 0);
});

test('empty shell of an issue scores low and names what is missing', () => {
  const result = auditIssue(issue('jira-issue-bad.json'), { now: NOW });
  assert.ok(result.score < 40, `score ${result.score}`);
  assert.equal(result.grade, 'D');
  const codes = result.findings.map((f) => f.code);
  for (const expected of ['vague-summary', 'thin-description', 'no-repro', 'no-ac', 'unassigned', 'zombie-in-progress', 'placeholder']) {
    assert.ok(codes.includes(expected), `missing ${expected}; got ${codes.join(',')}`);
  }
});

test('flags an in-progress issue that has gone quiet, but not one with recent comments', () => {
  const quiet = issue('jira-issue-good.json');
  quiet.fields.comment = { total: 0, comments: [] };
  const stale = auditIssue(quiet, { now: new Date('2027-06-01T00:00:00Z') });
  assert.ok(stale.findings.some((f) => f.code === 'zombie-in-progress'));
  assert.ok(stale.findings.some((f) => f.code === 'stale-issue'));

  const chatty = auditIssue(issue('jira-issue-good.json'), { now: new Date('2027-06-01T00:00:00Z') });
  assert.ok(!chatty.findings.some((f) => f.code === 'zombie-in-progress'));
});

test('every fix list is ordered critical first', () => {
  const result = auditIssue(issue('jira-issue-bad.json'), { now: NOW });
  assert.equal(result.topFixes[0].severity, 'critical');
  assert.ok(result.topFixes.length <= 5);
});
