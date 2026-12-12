import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { blindCompare, scoreBlindSheet, jaccard } from '../src/lib/blind.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, 'fixtures', name), 'utf8');
const NOW = new Date('2026-12-12T03:00:00.000Z');

const runbook = { id: '345678', title: 'Runbook: rotating the payment provider key', storage: fixture('page-runbook.html'), lastUpdated: '2026-12-01T00:00:00.000Z', owner: 'lead' };
const copy = { id: '456789', title: 'Runbook: rotating the payment provider key (v2 copy)', storage: fixture('page-runbook-copy.html'), lastUpdated: '2026-11-02T00:00:00.000Z', owner: 'other-team' };
const good = { id: '123456', title: 'Checkout latency budget', storage: fixture('page-good.html'), lastUpdated: '2026-11-18T00:00:00.000Z', owner: 'payments' };

test('identities are stripped from the packets', () => {
  const result = blindCompare([runbook, copy], { now: NOW });
  assert.equal(result.candidates.length, 2);
  for (const packet of result.candidates) {
    assert.match(packet.label, /^Candidate [A-D]$/);
    assert.ok(!TITLE_LEAK(packet), 'packet leaked a title');
    assert.ok(!JSON.stringify(packet).includes('Runbook: rotating'), 'packet leaked the runbook title');
    assert.ok(!JSON.stringify(packet.facts).includes('345678'), 'packet leaked a page id');
  }
});

const TITLE_LEAK = (packet) => Object.keys(packet).some((key) => /title|author|owner|space/i.test(key));

test('rubric has weighted dimensions and tie-break rule', () => {
  const result = blindCompare([runbook, copy], { now: NOW });
  assert.equal(result.rubric.dimensions.length, 7);
  assert.equal(result.rubric.dimensions.reduce((s, d) => s + d.weight, 0), 16);
  assert.match(result.rubric.tieBreak, /tie/i);
  assert.ok(result.rubric.instruction.some((line) => /anonymised|identity|blind/i.test(line)));
});

test('near-identical pages are flagged as duplicates', () => {
  const result = blindCompare([runbook, copy], { now: NOW });
  assert.equal(result.duplicateRisk.length, 1);
  assert.ok(result.duplicateRisk[0].similarity >= 0.6, `similarity ${result.duplicateRisk[0].similarity}`);
  assert.equal(result.duplicateRisk[0].verdict, 'near-duplicate');

  const distinct = blindCompare([runbook, good], { now: NOW });
  assert.notEqual(distinct.duplicateRisk[0].verdict, 'near-duplicate');
});

test('mapping is opt-out and, when present, restores identity', () => {
  const withMap = blindCompare([runbook, copy], { now: NOW, includeMapping: true });
  assert.equal(withMap.mapping[0].pageId, '345678');
  const without = blindCompare([runbook, copy], { now: NOW, includeMapping: false });
  assert.equal(without.mapping, undefined);
});

test('rejects candidate counts that cannot be blinded meaningfully', () => {
  assert.throws(() => blindCompare([runbook], { now: NOW }), /at least two/);
  assert.throws(() => blindCompare([runbook, copy, good, runbook, copy], { now: NOW }), /at most four/);
});

test('scoring ranks labels, weights dimensions, and reports a tie', () => {
  const clear = scoreBlindSheet({
    'Candidate A': { answerability: 5, clarity: 5, specificity: 5, verifiability: 5, completeness: 5, freshness: 5, navigability: 5 },
    'Candidate B': { answerability: 2, clarity: 3, specificity: 2, verifiability: 2, completeness: 2, freshness: 3, navigability: 2 },
  });
  assert.equal(clear.winner, 'Candidate A');
  assert.equal(clear.tie, false);
  assert.ok(clear.totals['Candidate A'] > clear.totals['Candidate B']);

  const equal = scoreBlindSheet({
    'Candidate A': { answerability: 4, clarity: 4, specificity: 4 },
    'Candidate B': { answerability: 4, clarity: 4, specificity: 4 },
  });
  assert.equal(equal.tie, true);
  assert.equal(equal.winner, null);
  assert.match(equal.note, /tie/i);
});

test('scoring rejects out-of-range values instead of guessing', () => {
  assert.throws(() => scoreBlindSheet({ 'Candidate A': { clarity: 9 } }), /Invalid score/);
});

test('redaction removes emails and mentions from excerpts', () => {
  const withPii = { ...runbook, storage: '<p>Ask minh.park@example.com or @minh about the key rotation process described here.</p>' };
  const result = blindCompare([withPii, good], { now: NOW });
  const packet = result.candidates[0];
  assert.ok(!packet.excerpt.includes('minh.park@example.com'));
  assert.ok(packet.excerpt.includes('[email]'));
  assert.ok(!packet.excerpt.includes('@minh'));
});

test('jaccard is 0 for empty and 1 for identical sets', () => {
  assert.equal(jaccard(new Set(), new Set()), 0);
  assert.equal(jaccard(new Set(['a', 'b']), new Set(['a', 'b'])), 1);
});
