/**
 * Confluence "storage format" (XHTML subset) -> structured text.
 *
 * Deliberately dependency-free: the app must run inside a Forge function with
 * no external egress and no LLM calls (Codegeist 2026 scores a $0 running app),
 * so parsing has to be deterministic and cheap.
 */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', middot: '·',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  copy: '©', reg: '®', trade: '™', deg: '°',
};

export function decodeEntities(input) {
  if (!input) return '';
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity[0] === '#') {
      const hex = entity[1] === 'x' || entity[1] === 'X';
      const code = hex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        try { return String.fromCodePoint(code); } catch { return match; }
      }
      return match;
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named === undefined ? match : named;
  });
}

export function stripTags(html) {
  if (!html) return '';
  let out = String(html);
  // Code / noformat bodies are literal text and may contain '<', '>' or '&'.
  // Park them behind a placeholder so tag stripping cannot eat them.
  const literal = [];
  const park = (content) => {
    literal.push(content);
    return `\u0000LITERAL${literal.length - 1}\u0000`;
  };
  out = out.replace(/<ac:plain-text-body>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/ac:plain-text-body>/g, (m, body) => park(body));
  out = out.replace(/<ac:plain-text-body>([\s\S]*?)<\/ac:plain-text-body>/g, (m, body) => park(body));
  out = out.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (m, body) => park(body));
  // Block boundaries become newlines so text keeps its shape.
  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<\/(p|li|tr|div|h[1-6]|blockquote|pre|table)>/gi, '\n');
  out = out.replace(/<hr\s*\/?>/gi, '\n');
  // Any remaining tag (including ac:/ri: namespaced tags) is markup.
  out = out.replace(/<[^>]+>/g, '');
  out = decodeEntities(out);
  out = out.replace(/\u0000LITERAL(\d+)\u0000/g, (m, index) => `\n${literal[Number(index)]}\n`);
  return out
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function splitSentences(text) {
  if (!text) return [];
  return text
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+|(?<=[.!?。？！])\s*/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

export function countWords(text) {
  if (!text) return 0;
  const latin = (text.match(/[A-Za-z0-9][A-Za-z0-9'’._/-]*/g) || []).length;
  const cjk = (text.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g) || []).length;
  // CJK scripts pack ~1.6 characters per "word" of information; this keeps the
  // reading-time / length heuristics meaningful for Korean and Japanese pages.
  return latin + Math.round(cjk / 1.6);
}

function collect(regex, html) {
  const found = [];
  let match;
  while ((match = regex.exec(html)) !== null) found.push(match);
  return found;
}

export function parseStorage(html) {
  const src = String(html || '');

  const headings = collect(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, src).map((m) => ({
    level: Number(m[1]),
    text: stripTags(m[2]).replace(/\n+/g, ' ').trim(),
  }));

  const links = collect(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, src).map((m) => {
    const href = decodeEntities(m[1]).trim();
    const text = stripTags(m[2]).replace(/\n+/g, ' ').trim();
    return { href, text, internal: href.startsWith('/') || href.includes('.atlassian.net/wiki/') };
  });

  // Confluence page links (<ac:link><ri:page ri:content-title="..."/>) are the
  // strongest "this page is wired into the knowledge base" signal.
  const pageLinks = collect(/<ri:page\b[^>]*ri:content-title="([^"]*)"/gi, src).map((m) => ({
    title: decodeEntities(m[1]).trim(),
  }));

  const macros = collect(/<ac:(structured-macro|macro|link|image|task-list|task|emoticon)\b([^>]*)>/gi, src).map((m) => {
    const kind = m[1].toLowerCase();
    const attrs = m[2] || '';
    const named = /ac:name="([^"]*)"/i.exec(attrs);
    const parameters = {};
    const block = src.slice(m.index, m.index + 2000);
    for (const p of collect(/<ac:parameter\b[^>]*ac:name="([^"]*)"[^>]*>([\s\S]*?)<\/ac:parameter>/gi, block)) {
      parameters[p[1]] = stripTags(p[2]).slice(0, 200);
    }
    return { name: (kind === 'structured-macro' || kind === 'macro' ? (named ? named[1] : '') : kind).toLowerCase(), parameters };
  });

  const text = stripTags(src);
  const blocks = text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const sentences = splitSentences(text);

  return {
    raw: src,
    text,
    blocks,
    sentences,
    words: countWords(text),
    headings,
    links,
    pageLinks,
    macros,
    codeBlocks: (src.match(/<ac:plain-text-body>/gi) || []).length + (src.match(/<pre\b/gi) || []).length,
    tables: (src.match(/<table\b/gi) || []).length,
    images: (src.match(/<ac:image\b|<ri:attachment\b/gi) || []).length,
    listItems: (src.match(/<li\b/gi) || []).length,
    placeholders: collect(/\b(TBD|TODO|FIXME|XXX)\b|작성\s*예정|추가\s*예정|미정|\?\?\?/gi, text).map((m) => m[0]),
  };
}
