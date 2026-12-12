/**
 * Local stand-in for the parts of the Confluence and Jira Cloud REST APIs this
 * app reads. It exists so the transport layer, the tools and the audit engine
 * can be tested together (request -> normalize -> audit -> output) without an
 * Atlassian login.
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, 'fixtures', name), 'utf8');

export const MOCK_SPACE_KEY = 'ENG';
export const MOCK_SPACE_ID = '778899';

const PAGES = [
  {
    id: '123456',
    title: 'Checkout latency budget',
    version: 4,
    lastUpdated: '2026-11-18T04:00:00.000Z',
    ownerId: '557058:1111',
    webui: '/spaces/ENG/pages/123456/Checkout+latency+budget',
    storage: fixture('page-good.html'),
  },
  {
    id: '234567',
    title: 'old checkout notes 2023-04-11',
    version: 1,
    lastUpdated: '2023-04-11T04:00:00.000Z',
    ownerId: null,
    webui: '/spaces/ENG/pages/234567/old+checkout+notes',
    storage: fixture('page-bad.html'),
  },
  {
    id: '345678',
    title: 'Runbook: rotating the payment provider key',
    version: 3,
    lastUpdated: '2026-12-01T04:00:00.000Z',
    ownerId: '557058:2222',
    webui: '/spaces/ENG/pages/345678/Runbook+rotating+the+payment+provider+key',
    storage: fixture('page-runbook.html'),
  },
  {
    id: '456789',
    title: 'Runbook: rotating the payment provider key (v2 copy)',
    version: 2,
    lastUpdated: '2026-11-02T04:00:00.000Z',
    ownerId: '557058:3333',
    webui: '/spaces/ENG/pages/456789/Runbook+v2+copy',
    storage: fixture('page-runbook-copy.html'),
  },
];

const BASE = 'https://mock-site.atlassian.net';

function pageJson(page, { withBody = true } = {}) {
  return {
    id: page.id,
    status: 'current',
    title: page.title,
    spaceId: MOCK_SPACE_ID,
    ownerId: page.ownerId,
    version: { number: page.version, createdAt: page.lastUpdated },
    ...(withBody ? { body: { storage: { value: page.storage, representation: 'storage' } } } : {}),
    _links: { base: `${BASE}/wiki`, webui: page.webui },
  };
}

function searchResults(cql) {
  let matched = PAGES;
  const spaceMatch = /space\s*=\s*"([^"]+)"/i.exec(cql);
  if (spaceMatch && spaceMatch[1] !== MOCK_SPACE_KEY) matched = [];
  const titleMatch = /title\s*~\s*"([^"]+)"/i.exec(cql);
  if (titleMatch) matched = matched.filter((p) => p.title.toLowerCase().includes(titleMatch[1].toLowerCase()));
  const cutoffMatch = /lastmodified\s*<=\s*"([^"]+)"/i.exec(cql);
  if (cutoffMatch) {
    const cutoff = new Date(`${cutoffMatch[1]}T23:59:59Z`).getTime();
    matched = matched.filter((p) => new Date(p.lastUpdated).getTime() <= cutoff);
  }
  return matched.map((p) => ({
    title: p.title,
    url: p.webui,
    content: { id: p.id, title: p.title, type: 'page' },
    _links: { base: `${BASE}/wiki` },
  }));
}

export function createMockAtlassian() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, BASE);
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    const pageMatch = /^\/wiki\/api\/v2\/pages\/(\d+)$/.exec(url.pathname);
    if (pageMatch) {
      const page = PAGES.find((p) => p.id === pageMatch[1]);
      return page ? send(200, pageJson(page)) : send(404, { message: 'Page not found' });
    }

    if (url.pathname === '/wiki/api/v2/spaces') {
      const keys = url.searchParams.get('keys');
      if (keys !== MOCK_SPACE_KEY) return send(200, { results: [] });
      return send(200, {
        results: [{
          id: MOCK_SPACE_ID,
          key: MOCK_SPACE_KEY,
          name: 'Engineering',
          description: { plain: { value: 'Engineering runbooks, decisions and specs.' } },
          _links: { base: `${BASE}/wiki`, webui: '/spaces/ENG' },
        }],
      });
    }

    if (url.pathname === '/wiki/rest/api/search') {
      const cql = url.searchParams.get('cql') || '';
      const limit = Number(url.searchParams.get('limit') || 25);
      return send(200, { results: searchResults(cql).slice(0, limit) });
    }

    const issueMatch = /^\/rest\/api\/3\/issue\/([A-Z0-9-]+)$/.exec(url.pathname);
    if (issueMatch) {
      const key = issueMatch[1];
      const file = key === 'PAY-455' ? 'jira-issue-bad.json' : 'jira-issue-good.json';
      const issue = JSON.parse(fixture(file));
      return send(200, issue);
    }

    return send(404, { message: `No mock for ${url.pathname}` });
  });

  return {
    server,
    baseUrl: BASE,
    async start() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      this.fetchBase = `http://127.0.0.1:${server.address().port}`;
      return this;
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
    },
    get port() {
      return server.address().port;
    },
  };
}

/** Adapter with the same contract as src/api/forge-adapter.js, using fetch. */
export function createFetchAdapter(baseUrl, { log } = {}) {
  return async function fetchJson(spec) {
    let url;
    switch (spec.endpoint) {
      case 'confluence.page':
        url = `${baseUrl}/wiki/api/v2/pages/${encodeURIComponent(spec.pageId)}?body-format=storage`;
        break;
      case 'confluence.space':
        url = `${baseUrl}/wiki/api/v2/spaces?keys=${encodeURIComponent(spec.spaceKey)}&limit=1`;
        break;
      case 'confluence.search':
        url = `${baseUrl}/wiki/rest/api/search?cql=${encodeURIComponent(spec.cql)}&limit=${spec.limit}&expand=content.version`;
        break;
      case 'jira.issue':
        url = `${baseUrl}/rest/api/3/issue/${encodeURIComponent(spec.issueKey)}`;
        break;
      default:
        throw new Error(`unknown endpoint ${spec.endpoint}`);
    }
    if (log) log(`${spec.endpoint} -> ${url}`);
    const res = await fetch(url);
    if (!res.ok) {
      const error = new Error(`mock ${spec.endpoint} ${res.status}`);
      error.status = res.status;
      throw error;
    }
    return res.json();
  };
}
