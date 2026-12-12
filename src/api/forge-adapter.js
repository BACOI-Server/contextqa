/**
 * Forge transport: maps a request descriptor to a `route`-built product fetch.
 *
 * `asUser()` is deliberate: Rovo MCP tools run as the person invoking them, so
 * an agent can never read a page or issue that the user could not open. It also
 * keeps the app honest in the Marketplace security review.
 */
import api, { route } from '@forge/api';
import { ApiError } from './atlassian.js';

const ISSUE_FIELDS = 'summary,description,issuetype,status,assignee,priority,duedate,labels,issuelinks,parent,comment,updated,created,resolution';

async function readJson(response, label) {
  if (!response.ok) {
    let detail = '';
    try { detail = (await response.text()).slice(0, 300); } catch (error) { /* body may be empty */ }
    throw new ApiError(`${label} failed with ${response.status}${detail ? `: ${detail}` : ''}`, response.status, response.status === 404 ? 'not_found' : 'api_error');
  }
  return response.json();
}

export function createForgeAdapter() {
  return async function fetchJson(spec) {
    switch (spec.endpoint) {
      case 'confluence.page': {
        const res = await api.asUser().requestConfluence(
          route`/wiki/api/v2/pages/${spec.pageId}?body-format=storage`,
          { headers: { Accept: 'application/json' } },
        );
        return readJson(res, `Confluence page ${spec.pageId}`);
      }
      case 'confluence.space': {
        const res = await api.asUser().requestConfluence(
          route`/wiki/api/v2/spaces?keys=${spec.spaceKey}&limit=1`,
          { headers: { Accept: 'application/json' } },
        );
        return readJson(res, `Confluence space ${spec.spaceKey}`);
      }
      case 'confluence.search': {
        const res = await api.asUser().requestConfluence(
          route`/wiki/rest/api/search?cql=${spec.cql}&limit=${spec.limit}&expand=content.version`,
          { headers: { Accept: 'application/json' } },
        );
        return readJson(res, 'Confluence search');
      }
      case 'jira.issue': {
        const res = await api.asUser().requestJira(
          route`/rest/api/3/issue/${spec.issueKey}?fields=${ISSUE_FIELDS}`,
          { headers: { Accept: 'application/json' } },
        );
        return readJson(res, `Jira issue ${spec.issueKey}`);
      }
      default:
        throw new ApiError(`Unknown endpoint ${spec.endpoint}`, 400, 'bad_input');
    }
  };
}
