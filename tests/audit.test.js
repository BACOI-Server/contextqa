import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { auditPage, auditSummary, DIMENSIONS } from '../src/lib/audit.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, 'fixtures', name), 'utf8');
const NOW = new Date('2026-12-12T03:00:00.000Z');

const good = {
  id: '123456',
  title: 'Checkout latency budget',
  storage: fixture('page-good.html'),
  lastUpdated: '2026-11-18T04:00:00.000Z',
  version: 4,
  owner: '557058:1111',
  url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/123456/Checkout+latency+budget',
  spaceKey: 'ENG',
};

const bad = {
  id: '234567',
  title: 'old checkout notes 2023-04-11',
  storage: fixture('page-bad.html'),
  lastUpdated: '2023-04-11T04:00:00.000Z',
  version: 1,
  owner: null,
  spaceKey: 'ENG',
};

test('well-written page scores an A and every dimension is near full marks', () => {
  const result = auditPage(good, { now: NOW });
  assert.equal(result.grade, 'A', JSON.stringify(result.dimensions.map((d) => [d.id, d.score])));
  assert.ok(result.score >= 85, `score ${result.score}`);
  for (const dim of result.dimensions) {
    assert.ok(dim.score / dim.max >= 0.8, `${dim.id} scored ${dim.score}/${dim.max}`);
  }
  assert.equal(result.findings.filter((f) => f.severity === 'critical').length, 0);
});

test('stale, ownerless, unfinished page scores a D with the expected critical findings', () => {
  const result = auditPage(bad, { now: NOW });
  assert.equal(result.grade, 'D', JSON.stringify(result.dimensions.map((d) => [d.id, d.score])));
  assert.ok(result.score < 40, `score ${result.score}`);
  const codes = result.findings.map((f) => f.code);
  for (const expected of ['no-summary', 'no-owner', 'stale-1y', 'placeholders', 'unmarked-deprecated', 'no-reference' + 's']) {
    assert.ok(codes.includes(expected), `missing finding ${expected}; got ${codes.join(',')}`);
  }
  const critical = result.findings.filter((f) => f.severity === 'critical').map((f) => f.code);
  assert.ok(critical.includes('stale-1y'));
  assert.ok(critical.includes('no-owner'));
  assert.ok(critical.includes('placeholders'));
});

test('every finding belongs to exactly one dimension and totals add up', () => {
  const result = auditPage(bad, { now: NOW });
  const grouped = result.dimensions.reduce((sum, d) => sum + d.findings.length, 0);
  assert.equal(grouped, result.findings.length);
  const total = result.dimensions.reduce((sum, d) => sum + d.score, 0);
  assert.equal(total, result.score);
  assert.deepEqual(result.dimensions.map((d) => d.id), DIMENSIONS.map((d) => d.id));
});

test('audit is deterministic for the same page and clock', () => {
  const a = auditPage(good, { now: NOW });
  const b = auditPage(good, { now: NOW });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('freshness degrades in steps with page age', () => {
  const fresh = auditPage({ ...good, lastUpdated: '2026-12-01T00:00:00.000Z' }, { now: NOW });
  const sixMonths = auditPage({ ...good, lastUpdated: '2026-05-01T00:00:00.000Z' }, { now: NOW });
  const year = auditPage({ ...good, lastUpdated: '2025-01-01T00:00:00.000Z' }, { now: NOW });
  const dim = (r) => r.dimensions.find((d) => d.id === 'freshness').score;
  assert.ok(dim(fresh) > dim(sixMonths));
  assert.ok(dim(sixMonths) > dim(year));
});

test('findings carry an evidence quote and a fix', () => {
  const result = auditPage(bad, { now: NOW });
  const withFix = result.findings.filter((f) => f.fix && f.fix.length > 10);
  assert.ok(withFix.length >= 8, `only ${withFix.length} findings carry a fix`);
  assert.ok(result.findings.some((f) => f.evidence && f.evidence.length > 0));
  assert.ok(result.topFixes.length >= 1 && result.topFixes.length <= 6);
  assert.equal(result.topFixes[0].severity, 'critical');
});

test('summary form drops detail but keeps the score', () => {
  const full = auditPage(good, { now: NOW });
  const brief = auditSummary(good, { now: NOW });
  assert.equal(brief.score, full.score);
  assert.equal(brief.grade, full.grade);
  assert.ok(brief.topFixes.length <= 3);
  assert.equal(brief.title, full.title);
});

test('handles an empty page without throwing', () => {
  const result = auditPage({ id: '9', title: '', storage: '' }, { now: NOW });
  assert.ok(result.score >= 0 && result.score <= 100);
  assert.ok(result.findings.length > 0);
});
