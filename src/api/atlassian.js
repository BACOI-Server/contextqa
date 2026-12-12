/**
 * Thin Atlassian REST client used by the tools.
 *
 * The transport is injected as `fetchJson(spec)`. `spec` is a small, validated
 * request descriptor — never a raw URL — because Forge requires product fetch
 * paths to be built with the `route` tagged template (see forge-adapter.js).
 * Tests inject an adapter that talks to a local mock of the Confluence/Jira API.
 */

const PAGE_PREFIX = '/wiki';

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'api_error';
  }
}

function normalizePage(raw) {
  const base = raw?._links?.base || '';
  const webui = raw?._links?.webui || '';
  const storage = raw?.body?.storage?.value ?? raw?.body?.view?.value ?? '';
  return {
    id: raw?.id,
    title: raw?.title || '',
    storage,
    lastUpdated: raw?.version?.createdAt || raw?.history?.lastUpdated?.when || null,
    version: raw?.version?.number || 1,
    owner: raw?.ownerId || null,
    spaceKey: raw?.spaceKey || raw?.space?.key || null,
    spaceId: raw?.spaceId || null,
    url: base && webui ? `${base.replace(/\/$/, '')}${webui}` : (webui || null),
  };
}

export function createAtlassianClient({ fetchJson }) {
  if (typeof fetchJson !== 'function') throw new Error('createAtlassianClient needs a fetchJson adapter');

  async function call(spec) {
    try {
      return await fetchJson(spec);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const status = error?.status || 0;
      if (status === 401 || status === 403) throw new ApiError('The app or user lacks permission for this content. Reinstall the app to grant the read scopes.', status, 'forbidden');
      if (status === 404) throw new ApiError(error.message || 'Content not found or not visible to this app.', 404, 'not_found');
      throw new ApiError(error.message || 'Atlassian request failed', status, error?.code || 'api_error');
    }
  }

  return {
    async getPage(pageId) {
      const id = String(pageId).trim();
      if (!/^\d+$/.test(id)) throw new ApiError(`pageId must be numeric, got "${pageId}"`, 400, 'bad_input');
      const data = await call({ endpoint: 'confluence.page', pageId: id });
      return normalizePage(data);
    },

    /** Same shape as getPage; kept as a named alias because scans call it per page. */
    async getPageMeta(pageId) {
      return this.getPage(pageId);
    },

    async getSpace(spaceKey) {
      const key = String(spaceKey || '').trim();
      if (!/^[A-Za-z0-9_~]+$/.test(key)) throw new ApiError(`Invalid space key "${spaceKey}"`, 400, 'bad_input');
      const data = await call({ endpoint: 'confluence.space', spaceKey: key });
      const space = (data.results || [])[0];
      if (!space) throw new ApiError(`Space "${key}" not found or not visible to this app.`, 404, 'not_found');
      const base = space._links?.base || '';
      return {
        id: space.id,
        key: space.key,
        name: space.name,
        url: base && space._links?.webui ? `${base.replace(/\/$/, '')}${space._links.webui}` : null,
        description: space.description?.plain?.value || null,
      };
    },

    async searchPages(cql, limit = 25) {
      const data = await call({ endpoint: 'confluence.search', cql, limit: Math.max(1, Math.min(100, limit)) });
      return (data.results || []).map((r) => normalizePage({
        ...(r.content || {}),
        title: r.title || r.content?.title,
        _links: {
          base: r._links?.base || r.content?._links?.base,
          webui: r.url || r.content?._links?.webui,
        },
      }));
    },

    async getIssue(issueKey) {
      const key = String(issueKey || '').trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw new ApiError(`issueKey must look like ABC-123, got "${issueKey}"`, 400, 'bad_input');
      return call({ endpoint: 'jira.issue', issueKey: key });
    },

    async findPageByTitle(spaceKey, title) {
      const cql = `space = "${String(spaceKey).replace(/"/g, '')}" AND title ~ "${String(title).replace(/"/g, '')}"`;
      const pages = await this.searchPages(cql, 5);
      if (!pages.length) throw new ApiError(`No page titled like "${title}" in space ${spaceKey}`, 404, 'not_found');
      return pages[0];
    },
  };
}

export { PAGE_PREFIX };
