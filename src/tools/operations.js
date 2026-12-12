/**
 * Tool operations. Each one is a plain async function of (payload, context) so
 * it can be exercised by tests and by the local MCP simulator without Forge.
 * The Forge entry point (src/index.js) only wires @forge/api into the context.
 */

import { auditPage, auditSummary } from '../lib/audit.js';
import { blindCompare, scoreBlindSheet } from '../lib/blind.js';
import { buildLlmsTxt, buildLlmsFullTxt } from '../lib/llms-txt.js';
import { auditIssue } from '../lib/jira-audit.js';
import { parseStorage } from '../lib/storage-text.js';

const DAY = 86400000;

function isoDate(date) {
  return new Date(date).toISOString().slice(0, 10);
}

function asJson(value) {
  return JSON.stringify(value, null, 2);
}

function requireString(payload, key) {
  const value = payload?.[key];
  if (value === undefined || value === null || String(value).trim() === '') {
    const err = new Error(`Missing required input "${key}"`);
    err.code = 'bad_input';
    throw err;
  }
  return String(value).trim();
}

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return /^(1|true|yes|y|on)$/i.test(String(value));
}

function toInt(value, fallback, { min = 1, max = 100 } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) throw Object.assign(new Error(`Expected a number, got "${value}"`), { code: 'bad_input' });
  return Math.max(min, Math.min(max, Math.round(num)));
}

/* ------------------------------------------------------------------ 1. audit a page */

export async function auditConfluencePage(payload, ctx) {
  const pageId = requireString(payload, 'pageId');
  const page = await ctx.client.getPage(pageId);
  const result = auditPage(page, { now: ctx.now });
  const includeText = toBool(payload.includeFixText, true);
  const out = {
    ok: true,
    tool: 'audit_confluence_page',
    page: { id: result.pageId, title: result.title, url: result.url, spaceKey: result.spaceKey, lastUpdated: result.lastUpdated },
    score: result.score,
    grade: result.grade,
    summary: result.summary,
    dimensions: result.dimensions.map((d) => ({
      id: d.id, label: d.label, score: d.score, max: d.max,
      findings: d.findings.map((f) => ({
        severity: f.severity, code: f.code, message: f.message,
        evidence: f.evidence, ...(includeText ? { fix: f.fix } : {}),
      })),
    })),
    topFixes: result.topFixes,
    stats: result.stats,
  };
  return out;
}

/* ------------------------------------------------------------------ 2. scan a space */

export async function scanStalePages(payload, ctx) {
  const spaceKey = requireString(payload, 'spaceKey');
  const staleDays = toInt(payload.staleDays, 180, { min: 7, max: 3650 });
  const limit = toInt(payload.limit, 10, { min: 1, max: 25 });
  const cutoff = new Date(ctx.now.getTime() - staleDays * DAY);
  const cql = `space = "${spaceKey.replace(/"/g, '')}" AND type = page AND lastmodified <= "${isoDate(cutoff)}" ORDER BY lastmodified ASC`;
  const candidates = await ctx.client.searchPages(cql, limit);

  const audits = [];
  for (const meta of candidates) {
    let page = meta;
    if (!page.storage) {
      try {
        page = await ctx.client.getPageMeta(meta.id);
      } catch (error) {
        audits.push({ pageId: meta.id, title: meta.title, url: meta.url, error: error.message });
        continue;
      }
    }
    audits.push(auditSummary(page, { now: ctx.now }));
  }

  const scored = audits.filter((a) => !a.error).sort((a, b) => a.score - b.score);
  const average = scored.length ? Math.round(scored.reduce((s, a) => s + a.score, 0) / scored.length) : null;

  return {
    ok: true,
    tool: 'scan_stale_pages',
    spaceKey,
    staleDays,
    cql,
    found: candidates.length,
    average,
    pages: [...scored, ...audits.filter((a) => a.error)],
    nextStep: scored.length
      ? `Fix the lowest page first: "${scored[0].title}" (${scored[0].score}/100). Then re-run this scan to show the delta.`
      : 'No pages older than the cutoff were returned; widen staleDays to check more of the space.',
  };
}

/* ------------------------------------------------------------------ 3. blind compare */

export async function blindPageCompare(payload, ctx) {
  const raw = requireString(payload, 'pageIds');
  const ids = raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  if (ids.length < 2 || ids.length > 4) {
    throw Object.assign(new Error('pageIds must list 2 to 4 page ids, e.g. "123,456"'), { code: 'bad_input' });
  }
  const pages = [];
  for (const id of ids) pages.push(await ctx.client.getPage(id));

  const result = blindCompare(pages.map((p) => ({ ...p, lastUpdated: p.lastUpdated })), {
    now: ctx.now,
    focus: payload.focus ? String(payload.focus) : undefined,
    includeMapping: toBool(payload.includeMapping, true),
  });

  return { ok: true, tool: 'blind_page_compare', ...result };
}

/** Second half of the blind protocol: turn a filled rubric sheet into a ranking. */
export async function scoreBlindComparison(payload) {
  let sheet = payload?.scores;
  if (typeof sheet === 'string') {
    try { sheet = JSON.parse(sheet); } catch { throw Object.assign(new Error('scores must be JSON like {"Candidate A":{"clarity":4,...}}'), { code: 'bad_input' }); }
  }
  if (!sheet || typeof sheet !== 'object') throw Object.assign(new Error('Missing "scores" object'), { code: 'bad_input' });
  return { ok: true, tool: 'score_blind_sheet', ...scoreBlindSheet(sheet) };
}

/* ------------------------------------------------------------------ 4. llms.txt export */

export async function exportSpaceLlmsTxt(payload, ctx) {
  const spaceKey = requireString(payload, 'spaceKey');
  const maxPages = toInt(payload.maxPages, 20, { min: 1, max: 50 });
  const includeScores = toBool(payload.includeScores, true);
  const includeFullText = toBool(payload.includeFullText, false);

  const space = await ctx.client.getSpace(spaceKey);
  const cql = `space = "${spaceKey.replace(/"/g, '')}" AND type = page ORDER BY lastmodified DESC`;
  const metas = await ctx.client.searchPages(cql, maxPages);

  const pages = [];
  for (const meta of metas) {
    try {
      const page = meta.storage ? meta : await ctx.client.getPage(meta.id);
      const doc = parseStorage(page.storage || '');
      const audit = auditPage(page, { now: ctx.now });
      pages.push({
        id: page.id,
        title: page.title,
        url: page.url,
        text: doc.text,
        score: audit.score,
        grade: audit.grade,
        topIssue: audit.topFixes[0]?.fix || null,
      });
    } catch (error) {
      pages.push({ id: meta.id, title: meta.title, url: meta.url, text: '', score: null, grade: null, topIssue: `could not read page: ${error.message}` });
    }
  }

  const llmsTxt = buildLlmsTxt(space, pages, { generatedAt: ctx.now, includeScores });
  const result = {
    ok: true,
    tool: 'export_space_llms_txt',
    space,
    pageCount: pages.length,
    llmsTxt,
    usage: 'Save as llms.txt at the space root and point agents/crawlers at it. Review-grade pages are ordered first.',
  };
  if (includeFullText) result.llmsFullTxt = buildLlmsFullTxt(space, pages, { maxPages: Math.min(10, maxPages) });
  return result;
}

/* ------------------------------------------------------------------ 5. Jira issue audit */

export async function auditJiraIssue(payload, ctx) {
  const issueKey = requireString(payload, 'issueKey');
  const issue = await ctx.client.getIssue(issueKey);
  return { ok: true, tool: 'audit_jira_issue', ...auditIssue(issue, { now: ctx.now }) };
}

/* ------------------------------------------------------------------ 6. find page by title */

export async function findConfluencePage(payload, ctx) {
  const spaceKey = requireString(payload, 'spaceKey');
  const title = requireString(payload, 'title');
  const page = await ctx.client.findPageByTitle(spaceKey, title);
  return {
    ok: true,
    tool: 'find_confluence_page',
    pageId: String(page.id),
    title: page.title,
    url: page.url,
    nextStep: 'Call audit_confluence_page with this pageId.',
  };
}

export const operations = {
  auditConfluencePage,
  scanStalePages,
  blindPageCompare,
  scoreBlindComparison,
  exportSpaceLlmsTxt,
  auditJiraIssue,
  findConfluencePage,
};

export { asJson, requireString, toBool, toInt };
