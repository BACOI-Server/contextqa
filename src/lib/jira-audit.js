/**
 * Jira issue "context completeness" audit.
 *
 * Same idea as the Confluence audit, applied to the unit of work: an issue that
 * an agent (Rovo, or a third-party MCP client) is asked to act on is only as
 * good as the context attached to it. Deterministic, no model call.
 */

const BUG_TYPES = /^(bug|결함|버그|defect)$/i;
const AC_TEXT = /(acceptance criteria|definition of done|done when|ac\s*:|수용\s*기준|완료\s*기준)/i;
const STEPS_TEXT = /(steps to reproduce|reproduction steps|how to reproduce|재현\s*절차|재현\s*방법)/i;
const ENV_TEXT = /(environment|browser|version|os\b|환경|버전)/i;
const PLACEHOLDER = /\b(TBD|TODO|FIXME|n\/?a|\?\?\?)\b|작성\s*예정|미정/i;

export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join('');
  const type = node.type;
  const children = () => (node.content || []).map(adfToText).join('');
  switch (type) {
    case 'text': {
      const link = (node.marks || []).find((mark) => mark.type === 'link');
      return link?.attrs?.href ? `${node.text || ''} (${link.attrs.href})` : (node.text || '');
    }
    case 'hardBreak': return '\n';
    case 'paragraph': return `${children()}\n\n`;
    case 'heading': return `${children()}\n\n`;
    case 'bulletList':
    case 'orderedList': return `${(node.content || []).map((li) => `- ${adfToText(li).trim()}`).join('\n')}\n\n`;
    case 'listItem': return children();
    case 'codeBlock': return `\n\`\`\`\n${children()}\n\`\`\`\n\n`;
    case 'blockquote': return `${children()}\n\n`;
    case 'rule': return '\n---\n';
    case 'mention': return `@${node.attrs?.text || node.attrs?.id || 'user'}`;
    case 'inlineCard':
    case 'blockCard': return `${node.attrs?.url || ''} `;
    case 'table': return `${children()}\n`;
    case 'tableRow': return `${(node.content || []).map(adfToText).join(' | ')}\n`;
    case 'tableCell':
    case 'tableHeader': return children();
    case 'mediaSingle':
    case 'mediaGroup': return '[image] ';
    default: return children();
  }
}

function fieldText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value.type) return adfToText(value).trim();
  return String(value);
}

const DAY = 86400000;

/**
 * @param {object} issue raw Jira issue ({ key, fields })
 * @param {object} options { now?: Date, staleInProgressDays?: number }
 */
export function auditIssue(issue, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const fields = issue.fields || {};
  const summary = fieldText(fields.summary);
  const description = fieldText(fields.description);
  const typeName = fields.issuetype?.name || '';
  const isBug = BUG_TYPES.test(typeName);
  const words = description.split(/\s+/).filter(Boolean).length;
  const findings = [];
  const add = (severity, code, message, evidence, fix) => findings.push({ severity, code, message, evidence, fix });

  let score = 0;

  // 1. problem statement (25)
  let p = 0;
  if (summary.length >= 15 && summary.length <= 120) p += 8;
  else add('warning', 'summary-length', `Summary is ${summary.length} chars; it should be a 15–120 char statement of the problem.`, summary, 'Rewrite the summary as "<what is wrong or needed> for <whom> in <where>".');
  if (!/^(bug|issue|error|fix|problem|버그|오류|수정)$/i.test(summary.trim())) p += 4;
  else add('critical', 'vague-summary', 'Summary is a single generic word.', summary, 'State the actual symptom or outcome in the summary.');
  if (words >= 40) p += 10;
  else if (words >= 15) p += 6;
  else add('critical', 'thin-description', `Description has ${words} words; not enough context to act on.`, description.slice(0, 120), 'Add: current behaviour, expected behaviour, who is affected, and how often.');
  if (isBug && /(expected|actual|instead|기대|실제)/i.test(description)) p += 3;
  score += Math.min(p, 25);

  // 2. reproducibility (20)
  let r = 0;
  if (STEPS_TEXT.test(description) || /(^|\n)\s*1[.)]\s/.test(description)) r += 10;
  else if (isBug) add('critical', 'no-repro', 'Bug without reproduction steps.', '', 'Add numbered steps: entry point, action, observed result.');
  if (ENV_TEXT.test(description)) r += 5;
  else if (isBug) add('warning', 'no-environment', 'No environment details (build, browser, OS, tenant).', '', 'Add the environment line: version/build, browser, OS, tenant or data set.');
  if (/(frequency|always|intermittent|재현율|항상|간헐)/i.test(description)) r += 5;
  score += Math.min(r, 20);

  // 3. acceptance criteria (20)
  let a = 0;
  if (AC_TEXT.test(description)) a += 14;
  else add('critical', 'no-ac', 'No acceptance criteria: "done" is undefined, so the issue can never be closed with confidence.', '', 'Add 2–5 checkable acceptance criteria ("Given … when … then …").');
  if (/- \[[ x]\]/.test(description) || /(^|\n)\s*[-*]\s/.test(description)) a += 6;
  score += Math.min(a, 20);

  // 4. links and decisions (15)
  let l = 0;
  const links = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];
  if (links.length >= 1) l += 7;
  else add('warning', 'no-links', 'No linked issues (parent epic, blocker, duplicate, related decision).', '', 'Link the epic, the bug that introduced it, and the decision or spec page.');
  if (fields.parent || fields.epic) l += 4;
  if (/https?:\/\/[^\s]*atlassian\.net\/wiki[^\s]*/i.test(description)) l += 4;
  else add('info', 'no-doc-link', 'No Confluence page linked: the context lives in someone\'s head.', '', 'Link the spec/decision page so an agent can pull the background.');
  score += Math.min(l, 15);

  // 5. ownership and state (10)
  let o = 0;
  if (fields.assignee) o += 5;
  else add('warning', 'unassigned', 'Unassigned issue.', '', 'Assign an owner; unowned work quietly rots.');
  if (fields.priority || fields.duedate || fields.sprint) o += 3;
  if (fields.labels && fields.labels.length) o += 2;
  score += Math.min(o, 10);

  // 6. freshness (10)
  let f = 0;
  const updated = fields.updated ? new Date(fields.updated) : null;
  const age = updated ? Math.floor((now - updated) / DAY) : null;
  const inProgress = /in progress|진행 중/i.test(fields.status?.name || '');
  const comments = fields.comment?.total ?? (Array.isArray(fields.comment?.comments) ? fields.comment.comments.length : 0);
  if (age !== null && age <= 90) f += 6;
  else if (age !== null) add('warning', 'stale-issue', `Not updated in ${age} days.`, '', 'Re-confirm it is still real, then update or close it.');
  if (inProgress && age !== null && age > (options.staleInProgressDays || 30) && comments === 0) {
    add('critical', 'zombie-in-progress', `In progress for ${age} days with no comment: progress is invisible.`, '', 'Post a status comment (what is done, what is blocked, next step) or move it back.');
  } else {
    f += 4;
  }
  score += Math.min(f, 10);

  const placeholders = PLACEHOLDER.exec(description);
  if (placeholders) add('warning', 'placeholder', 'The description still contains an unfinished marker.', placeholders[0], 'Replace the placeholder with the real value or delete the line.');

  const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : 'D';
  const ranked = [...findings].sort((x, z) => ({ critical: 0, warning: 1, info: 2 })[x.severity] - ({ critical: 0, warning: 1, info: 2 })[z.severity]);

  return {
    issueKey: issue.key || null,
    summary,
    type: typeName || null,
    status: fields.status?.name || null,
    assignee: fields.assignee?.displayName || null,
    updated: fields.updated || null,
    ageDays: age,
    score,
    grade,
    summaryLine: `Grade ${grade} (${score}/100) for ${issue.key || 'issue'}; ${ranked.filter((x) => x.severity !== 'info').length} fix(es) before an agent can act on it reliably.`,
    findings,
    topFixes: ranked.slice(0, 5).map((x) => ({ severity: x.severity, code: x.code, fix: x.fix })),
  };
}
