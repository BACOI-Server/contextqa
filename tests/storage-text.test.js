import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseStorage, stripTags, decodeEntities, countWords } from '../src/lib/storage-text.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, 'fixtures', name), 'utf8');

test('decodes named and numeric entities', () => {
  assert.equal(decodeEntities('a &amp; b &lt;c&gt; &#169; &#x2014;'), 'a & b <c> © —');
  assert.equal(decodeEntities('&unknown; stays'), '&unknown; stays');
});

test('stripTags keeps block structure and drops markup', () => {
  const html = '<p>First</p><p>Second<br/>line</p><ul><li>a</li><li>b</li></ul>';
  assert.equal(stripTags(html), 'First\nSecond\nline\na\nb');
});

test('keeps code block content literal in storage format', () => {
  const html = '<p>Run</p><ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[SELECT * FROM users WHERE id < 10;]]></ac:plain-text-body></ac:structured-macro>';
  const doc = parseStorage(html);
  assert.match(doc.text, /SELECT \* FROM users WHERE id < 10;/);
  assert.equal(doc.codeBlocks, 1);
});

test('extracts headings, links, page links and macros', () => {
  const doc = parseStorage(fixture('page-good.html'));
  assert.ok(doc.headings.some((h) => h.level === 1 && h.text === 'Checkout latency budget'));
  assert.ok(doc.headings.some((h) => /^How do we measure/.test(h.text)));
  assert.ok(doc.links.some((l) => l.href.startsWith('https://grafana.internal.example.com')));
  assert.ok(doc.links.every((l) => typeof l.internal === 'boolean'));
  assert.ok(doc.macros.some((m) => m.name === 'info'));
  assert.ok(doc.macros.some((m) => m.name === 'link'));
  assert.ok(doc.tables >= 1);
  assert.ok(doc.words > 100);
});

test('counts Korean text toward word count', () => {
  const doc = parseStorage('<p>대게 가격은 1kg에 5만원입니다. 오늘 물량이 좋습니다.</p>');
  assert.ok(doc.words >= 4, `expected Korean words to count, got ${doc.words}`);
  assert.ok(countWords('hello world') === 2);
});
