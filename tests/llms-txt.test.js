import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLlmsTxt, buildLlmsFullTxt } from '../src/lib/llms-txt.js';

const space = { key: 'ENG', name: 'Engineering', url: 'https://example.atlassian.net/wiki/spaces/ENG', description: 'Engineering runbooks and decisions.' };

const pages = [
  { id: '1', title: 'Checkout latency budget', url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/1', text: 'Checkout p95 latency is 640 ms against an 800 ms budget. The pricing service owns 410 ms of it.', score: 95, grade: 'A' },
  { id: '2', title: 'old checkout notes', url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/2', text: 'So basically the checkout thing was slow and we looked at it.', score: 12, grade: 'D', topIssue: 'Add a Summary section with the answer.' },
  { id: '3', title: 'Runbook: rotating the key', url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/3', text: 'Rotate the provider key every 90 days. Create the new key, promote it, revoke after 24 hours.', score: 78, grade: 'B' },
];

test('produces a valid llms.txt skeleton', () => {
  const out = buildLlmsTxt(space, pages, { generatedAt: new Date('2026-12-12T00:00:00Z'), includeScores: true });
  assert.ok(out.startsWith('# Engineering\n'), 'starts with an H1');
  assert.match(out, /\n> /, 'has a blockquote summary');
  assert.match(out, /\n## Pages\n/);
  assert.match(out, /- \[Checkout latency budget\]\(https:\/\/example\.atlassian\.net/);
  assert.match(out, /## Needs review before citing/);
  assert.match(out, /Generated 2026-12-12/);
});

test('orders pages by quality so reliable context comes first', () => {
  const out = buildLlmsTxt(space, pages, { includeScores: false });
  const a = out.indexOf('Checkout latency budget');
  const b = out.indexOf('Runbook: rotating the key');
  const c = out.indexOf('old checkout notes');
  assert.ok(a < b && b < c, 'expected A < B < D order');
});

test('truncates summaries and keeps one line per page', () => {
  const long = { ...pages[0], text: `${'word '.repeat(200)}END` };
  const out = buildLlmsTxt(space, [long], { maxCharsPerPage: 50 });
  const line = out.split('\n').find((l) => l.startsWith('- ['));
  assert.ok(line.length < 200, `line too long: ${line.length}`);
  assert.ok(!line.includes('END'));
});

test('a page whose body starts with its own H1 does not repeat the title as the summary', () => {
  const page = { id: '7', title: 'Runbook: rotating the key', url: 'https://x/pages/7', text: 'Runbook: rotating the key\n\nRotate the provider key every 90 days by creating a new key and revoking the old one after 24 hours.' };
  const out = buildLlmsTxt(space, [page], {});
  const line = out.split('\n').find((l) => l.startsWith('- [Runbook'));
  assert.match(line, /: Rotate the provider key every 90 days/);
});

test('falls back to a page URL when the space has none', () => {
  const out = buildLlmsTxt({ key: 'OPS', name: 'Ops' }, [{ id: '42', title: 'Deploy', text: 'Deploy steps go here, with enough words to qualify as a summary.' }], {});
  assert.match(out, /page:42/);
});

test('full-text companion contains page bodies and separators', () => {
  const out = buildLlmsFullTxt(space, pages, { maxPages: 2 });
  assert.match(out, /# Engineering — full text/);
  assert.equal((out.match(/^---$/gm) || []).length, 2);
  assert.match(out, /Source: https:\/\/example\.atlassian\.net/);
});
