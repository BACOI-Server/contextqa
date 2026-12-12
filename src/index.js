/**
 * ContextQA — Forge entry point.
 *
 * Every export here is an `action` function referenced by manifest.yml and
 * exposed to agents through the `rovo:mcp` module. Functions receive the tool
 * input as `payload`, fetch data as the invoking user, run the deterministic
 * audit engine, and return a JSON string that the agent can read directly.
 */
import { createAtlassianClient } from './api/atlassian.js';
import { createForgeAdapter } from './api/forge-adapter.js';
import {
  auditConfluencePage,
  scanStalePages,
  blindPageCompare,
  scoreBlindComparison,
  exportSpaceLlmsTxt,
  auditJiraIssue,
  findConfluencePage,
} from './tools/operations.js';

function context() {
  return {
    client: createAtlassianClient({ fetchJson: createForgeAdapter() }),
    now: new Date(),
  };
}

async function run(name, payload, fn) {
  try {
    const result = await fn(payload || {}, context());
    return JSON.stringify({ ...result, toolRun: name, ok: true });
  } catch (error) {
    console.error(`[ContextQA] ${name} failed`, error?.stack || error);
    return JSON.stringify({
      ok: false,
      toolRun: name,
      error: {
        code: error?.code || 'internal_error',
        message: error?.message || 'Unexpected error',
      },
      hint: error?.code === 'forbidden'
        ? 'The app needs the read scopes approved for this user. Ask a site admin to re-run forge install and approve access.'
        : undefined,
    });
  }
}

export const auditPage = (payload) => run('audit_confluence_page', payload, auditConfluencePage);
export const scanPages = (payload) => run('scan_stale_pages', payload, scanStalePages);
export const blindCompare = (payload) => run('blind_page_compare', payload, blindPageCompare);
export const scoreBlind = (payload) => run('score_blind_sheet', payload, scoreBlindComparison);
export const exportLlms = (payload) => run('export_space_llms_txt', payload, exportSpaceLlmsTxt);
export const auditIssue = (payload) => run('audit_jira_issue', payload, auditJiraIssue);
export const findPage = (payload) => run('find_confluence_page', payload, findConfluencePage);
