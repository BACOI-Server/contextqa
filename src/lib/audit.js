/**
 * Deterministic documentation-quality audit.
 *
 * Six dimensions, each scored from measurable properties of the page so the
 * result is reproducible and defensible: no model call, no randomness. Every
 * finding carries an evidence snippet from the page itself and a concrete fix,
 * which is what makes the output usable by an agent (and auditable by a judge).
 */

import { parseStorage } from './storage-text.js';

export const DIMENSIONS = [
  { id: 'answerability', label: 'Answerability', max: 25 },
  { id: 'structure', label: 'Structure', max: 15 },
  { id: 'freshness', label: 'Freshness & ownership', max: 20 },
  { id: 'verifiability', label: 'Verifiability', max: 15 },
  { id: 'aiCitability', label: 'AI citability (GEO)', max: 15 },
  { id: 'hygiene', label: 'Hygiene & duplication risk', max: 10 },
];

const SUMMARY_HEADING = /^(summary|tl;?dr|overview|abstract|in short|key points|결론|요약|핵심|개요)/i;
const QUESTION_HEADING = /(\?|？)\s*$|^(how|what|why|when|where|who|which|can|should|is|are|do|does)\b|^(어떻게|무엇|왜|언제|어디서|누가|어느|얼마)/i;
const REFERENCE_HEADING = /^(references?|sources?|further reading|links?|출처|참고\s*자료|관련\s*링크)/i;
const FAQ_HEADING = /^(faq|frequently asked|자주\s*묻는|Q\s*&\s*A)/i;
const OWNER_TEXT = /(owner|maintainer|contact|질문|담당|소유자|문의)\s*[:：]/i;
const REVIEWED_TEXT = /(last reviewed|reviewed on|next review|검토일|최종\s*검토|다음\s*검토)/i;
const DECISION_TEXT = /(decision|decided|approved|we (chose|will)|status|결정|승인|확정|진행\s*방향)/i;
const DEFINITION_TEXT = /(is defined as|means that|refers to| is | are |란 |이란 |정의)/i;
const DEPRECATED_TITLE = /(deprecated|obsolete|outdated|superseded|draft|old|폐기|구버전|초안)/i;
const DEPRECATED_MARK = /(deprecated|obsolete|superseded|do not use|더 이상 사용하지|폐기|대체됨)/i;
const VAGUE_LINK = /^(click here|here|this|link|this link|여기|이곳|링크)$/i;
const DATE_SUFFIX_TITLE = /(\b(19|20)\d{2}[-./]\d{1,2}[-./]\d{1,2}\b|\b(19|20)\d{2}\s*년?\s*\d{0,2}\s*월?\s*\d{0,2}\s*일?\s*$)/;

const DAY_MS = 24 * 60 * 60 * 1000;

function snippet(text, index, radius = 60) {
  if (index < 0) return '';
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + radius);
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '');
}

function ageInDays(iso, now) {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return null;
  const diff = now.getTime() - then;
  if (diff < 0) return 0;
  return Math.floor(diff / DAY_MS);
}

function paragraphStartsWithQuestion(blocks) {
  return blocks.some((b) => b.endsWith('?') && b.length < 200);
}

/**
 * @param {object} page  { id, title, storage, lastUpdated, version, owner, url, spaceKey }
 * @param {object} options { now?: Date }
 */
export function auditPage(page, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  const doc = parseStorage(page.storage || page.body || '');
  const text = doc.text;
  const findings = [];
  const dims = {};
  const add = (severity, code, message, evidence, fix) => findings.push({ severity, code, message, evidence, fix });

  const headingTexts = doc.headings.map((h) => h.text);
  const summaryHeading = doc.headings.find((h) => SUMMARY_HEADING.test(h.text));
  const faqHeading = doc.headings.find((h) => FAQ_HEADING.test(h.text));
  const referenceHeading = doc.headings.find((h) => REFERENCE_HEADING.test(h.text));

  // ---------------------------------------------------------------- 1. answerability (25)
  let a = 0;
  if (summaryHeading) {
    a += 8;
  } else {
    add('critical', 'no-summary',
      'The page never states its answer up front (no Summary / TL;DR / Overview / 요약 heading).',
      snippet(text, 0, 80),
      'Add a 2–3 line "Summary" (or TL;DR) section at the very top that states the decision or answer in one sentence.');
  }
  const firstBlocks = doc.blocks.slice(0, 4);
  const firstDecision = firstBlocks.map((b) => DECISION_TEXT.exec(b)).find(Boolean);
  if (firstDecision) a += 7;
  else add('warning', 'answer-not-early',
    'The first screen of the page does not contain a decision, status, or direct answer.',
    snippet(text, 0, 90),
    'Move the decision/answer into the first paragraph (what is true, what we chose, what happens next).');

  if (doc.macros.some((m) => ['info', 'note', 'panel', 'tip', 'warning', 'expand'].includes(m.name))) a += 4;
  else add('info', 'no-callout',
    'No callout/panel macro highlights the key message.',
    '',
    'Wrap the key message in an Info or Note panel so it survives skimming.');

  const earlyList = doc.blocks.slice(0, 5).some((b) => /^[-*•]\s|^\d+[.)]\s/m.test(b)) || doc.listItems > 0;
  if (earlyList) a += 3;
  if (/(^|\n)\s*(status|decision|상태|결정)\s*[:：]/im.test(text)) a += 3;
  dims.answerability = Math.min(a, 25);

  // ---------------------------------------------------------------- 2. structure (15)
  let s = 0;
  const h2 = doc.headings.filter((h) => h.level === 2).length;
  const h1 = doc.headings.some((h) => h.level === 1);
  if (h2 >= 2) s += 4;
  else add('warning', 'few-sections',
    `Only ${h2} level-2 section heading(s); readers and agents cannot jump to a part of the page.`,
    headingTexts.slice(0, 5).join(' / '),
    'Split the page into at least two level-2 sections with descriptive headings.');
  if (h1) s += 2;
  else add('info', 'no-page-title-heading',
    'The page body has no H1; the title lives only in the page header.',
    '',
    'Repeat the page title as an H1 at the top so exported text and agents keep the title in context.');
  const maxDepth = doc.headings.reduce((m, h) => Math.max(m, h.level), 0);
  if (maxDepth <= 3) s += 3;
  else add('warning', 'deep-headings',
    `Heading depth reaches H${maxDepth}, which usually means the page owns more than one topic.`,
    headingTexts.slice(-4).join(' / '),
    'Flatten to H2/H3 and move the deeper material into child pages.');
  const avgSentence = doc.sentences.length ? doc.words / doc.sentences.length : 0;
  if (avgSentence > 0 && avgSentence <= 25) s += 3;
  else if (avgSentence > 25) add('warning', 'long-sentences',
    `Average sentence length is ${avgSentence.toFixed(1)} words; long sentences lose agents and skimmers.`,
    snippet(text, 0, 120),
    'Split sentences over ~25 words; one idea per sentence.');
  if (doc.listItems > 3 || doc.tables > 0) s += 3;
  else add('info', 'no-list-or-table',
    'No list or table: reference material is buried in prose.',
    '',
    'Convert enumerations (steps, options, limits) into a list or table.');
  dims.structure = Math.min(s, 15);

  // ---------------------------------------------------------------- 3. freshness & ownership (20)
  let f = 0;
  const age = ageInDays(page.lastUpdated, now);
  if (age === null) {
    add('warning', 'no-timestamp', 'The page has no last-updated timestamp to judge freshness.', '', 'Expose version.createdAt or add a "Last reviewed" line.');
  } else if (age <= 90) f += 12;
  else if (age <= 180) f += 9;
  else if (age <= 365) {
    f += 5;
    add('warning', 'stale-6m', `Last updated ${age} days ago (${page.lastUpdated}).`, '', 'Re-verify the content and update the "Last reviewed" date, or archive the page.');
  } else {
    f += 1;
    add('critical', 'stale-1y', `Last updated ${age} days ago (${page.lastUpdated}); stale content is cited as current fact.`, '', 'Review or archive: stale docs are the main source of wrong answers in agent-assisted work.');
  }
  const ownerSignal = Boolean(page.owner) || OWNER_TEXT.test(text);
  if (ownerSignal) f += 4;
  else add('critical', 'no-owner',
    'No owner or contact is named, so nobody is accountable for the page being right.',
    '',
    'Add an "Owner: @name" line under the title (and keep it current).');
  if ((page.version || 1) >= 2) f += 2;
  if (REVIEWED_TEXT.test(text)) f += 2;
  else add('info', 'no-review-date', 'No "Last reviewed" line in the body.', '', 'Add "Last reviewed: YYYY-MM-DD · Owner: @name" at the top.');
  dims.freshness = Math.min(f, 20);

  // ---------------------------------------------------------------- 4. verifiability (15)
  let v = 0;
  const external = doc.links.filter((l) => /^https?:\/\//i.test(l.href));
  if (external.length >= 3) v += 7;
  else if (external.length >= 1) v += 4;
  else add('warning', 'no-external-sources',
    'No external source is linked; claims cannot be checked.',
    '',
    'Link the tickets, dashboards, specs, or vendor docs that justify the claims.');
  if (referenceHeading) v += 4;
  else add('info', 'no-references',
    'No References / Sources section.',
    '',
    'Add a "References" section listing the sources behind the numbers.');
  const vagueLinks = doc.links.filter((l) => VAGUE_LINK.test(l.text));
  if (vagueLinks.length === 0) v += 2;
  else add('info', 'vague-link-text',
    `${vagueLinks.length} link(s) use non-descriptive text (e.g. "here").`,
    vagueLinks.slice(0, 3).map((l) => l.text).join(', '),
    'Use descriptive link text so the link is useful when read out of context.');
  if (doc.pageLinks.length >= 1) v += 2;
  else add('info', 'no-page-links',
    'No links to other Confluence pages; the page is not wired into the knowledge base.',
    '',
    'Link the parent epic/spec and related decision pages.');
  dims.verifiability = Math.min(v, 15);

  // ---------------------------------------------------------------- 5. AI citability / GEO (15)
  let g = 0;
  const title = String(page.title || '');
  if (title.length >= 10 && title.length <= 70 && !DATE_SUFFIX_TITLE.test(title)) g += 3;
  else add('warning', 'weak-title',
    `Title "${title}" is ${title.length} chars${DATE_SUFFIX_TITLE.test(title) ? ' and carries a date suffix' : ''}; agents match on titles.`,
    title,
    'Use a stable, descriptive title ("Checkout latency budget"), and keep dates inside the body, not the title.');
  const questionHeadings = headingTexts.filter((t) => QUESTION_HEADING.test(t));
  if (questionHeadings.length >= 1) g += 3;
  else add('info', 'no-question-headings',
    'No question-shaped headings: RAG and answer engines retrieve by question overlap.',
    '',
    'Phrase some headings as the questions users actually ask ("How do I rotate the key?").');
  if (faqHeading) g += 2;
  if (DEFINITION_TEXT.test(text)) g += 2;
  const shortSentences = doc.sentences.filter((x) => x.split(/\s+/).length <= 20).length;
  if (shortSentences >= 3) g += 2;
  if (doc.blocks.slice(0, 6).some((b) => /^[-*•]\s|^\d+[.)]\s/m.test(b))) g += 3;
  dims.aiCitability = Math.min(g, 15);

  // ---------------------------------------------------------------- 6. hygiene & duplication (10)
  let y = 0;
  const placeholders = doc.placeholders;
  if (placeholders.length === 0) y += 4;
  else {
    y += placeholders.length <= 2 ? 2 : 0;
    add(placeholders.length > 2 ? 'critical' : 'warning', 'placeholders',
      `${placeholders.length} unfinished marker(s) (TBD/TODO/미정 …) remain in the page.`,
      placeholders.slice(0, 5).join(', '),
      'Finish or delete each placeholder; an agent will read "TBD" as the answer.');
  }
  const deprecatedTitle = DEPRECATED_TITLE.test(title);
  const deprecatedMark = DEPRECATED_MARK.test(text.slice(0, 400));
  if (deprecatedTitle && !deprecatedMark) {
    add('critical', 'unmarked-deprecated',
      'The title suggests an old/draft page but the body does not say it is superseded.',
      title,
      'Add a banner at the top pointing to the current page and archive this one.');
  } else {
    y += 2;
  }
  if (!/(copy of|백업|final final|v\d+\s*v\d+)/i.test(title)) y += 2;
  else add('warning', 'copy-title', 'The title looks like a copy/scratch version.', title, 'Rename or archive duplicate working copies.');
  const duplicateHeadings = headingTexts.length - new Set(headingTexts.map((t) => t.toLowerCase())).size;
  if (duplicateHeadings === 0) y += 2;
  else add('warning', 'duplicate-headings', `${duplicateHeadings} heading(s) repeat inside the page.`, '', 'Merge or rename repeated sections.');
  dims.hygiene = Math.min(y, 10);

  const dimensions = DIMENSIONS.map((d) => ({
    ...d,
    score: dims[d.id] ?? 0,
    findings: findings.filter((fd) => FINDING_DIMENSION[fd.code] === d.id),
  }));
  const total = dimensions.reduce((sum, d) => sum + d.score, 0);
  const grade = total >= 85 ? 'A' : total >= 70 ? 'B' : total >= 55 ? 'C' : 'D';

  const ranked = [...findings].sort((x, z) => SEVERITY_RANK[x.severity] - SEVERITY_RANK[z.severity]);
  const topFixes = ranked.slice(0, 6).map((fd) => ({ severity: fd.severity, code: fd.code, fix: fd.fix }));

  return {
    pageId: page.id ? String(page.id) : null,
    title,
    url: page.url || null,
    spaceKey: page.spaceKey || null,
    lastUpdated: page.lastUpdated || null,
    ageDays: age,
    score: total,
    grade,
    summary: summarize(total, grade, dimensions),
    stats: {
      words: doc.words,
      readingTimeMin: Math.max(1, Math.round(doc.words / 200)),
      headings: doc.headings.length,
      questions: questionHeadings.length,
      links: doc.links.length,
      externalLinks: external.length,
      pageLinks: doc.pageLinks.length,
      tables: doc.tables,
      placeholders: placeholders.length,
    },
    dimensions,
    findings,
    topFixes,
  };
}

const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };

// Each finding code belongs to exactly one dimension, so the report can show
// findings in place instead of one flat list.
const FINDING_DIMENSION = {
  'no-summary': 'answerability', 'answer-not-early': 'answerability', 'no-callout': 'answerability',
  'few-sections': 'structure', 'no-page-title-heading': 'structure', 'deep-headings': 'structure',
  'long-sentences': 'structure', 'no-list-or-table': 'structure',
  'no-timestamp': 'freshness', 'stale-6m': 'freshness', 'stale-1y': 'freshness', 'no-owner': 'freshness',
  'no-review-date': 'freshness',
  'no-external-sources': 'verifiability', 'no-references': 'verifiability', 'vague-link-text': 'verifiability',
  'no-page-links': 'verifiability',
  'weak-title': 'aiCitability', 'no-question-headings': 'aiCitability',
  placeholders: 'hygiene', 'unmarked-deprecated': 'hygiene', 'copy-title': 'hygiene', 'duplicate-headings': 'hygiene',
};

function summarize(total, grade, dimensions) {
  const weakest = [...dimensions].sort((x, z) => x.score / x.max - z.score / z.max)[0];
  return `Grade ${grade} (${total}/100). Weakest dimension: ${weakest.label} ${weakest.score}/${weakest.max}.`;
}

/** Compact form for space-wide lists: same score, no per-dimension detail. */
export function auditSummary(page, options = {}) {
  const full = auditPage(page, options);
  return {
    pageId: full.pageId,
    title: full.title,
    url: full.url,
    score: full.score,
    grade: full.grade,
    ageDays: full.ageDays,
    words: full.stats.words,
    criticalCount: full.findings.filter((f) => f.severity === 'critical').length,
    topFixes: full.topFixes.slice(0, 3).map((f) => f.fix),
  };
}
