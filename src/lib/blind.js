/**
 * ZeroLabel-style blind comparison.
 *
 * The original ZeroLabel rule: a reviewer that knows whose work it is grading
 * drifts toward the author, the team, or the most recent doc. So the candidates
 * are stripped of identity and presented as "Candidate A/B/C", scored against a
 * fixed rubric, and only afterwards unmapped. This module produces the packet;
 * the agent (or a human) does the judging.
 */

import { parseStorage, splitSentences, countWords } from './storage-text.js';

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'have', 'has', 'not', 'you', 'our', 'they', 'their', 'will', 'can', 'all', 'any', 'but', 'its', 'into', 'when', 'then', 'than', 'them', 'there', 'here', 'also', 'such', 'may', 'must']);

function tokens(text) {
  return (text.toLowerCase().match(/[a-z0-9]+|[\uac00-\ud7af]{2,}/g) || []).filter((t) => !STOP.has(t));
}

function shingles(words, size = 5) {
  const set = new Set();
  for (let i = 0; i + size <= words.length; i += 1) set.add(words.slice(i, i + size).join(' '));
  if (words.length < size && words.length) set.add(words.join(' '));
  return set;
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const item of a) if (b.has(item)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function redact(text) {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/https?:\/\/[^\s)]+/g, '[link]')
    .replace(/@[A-Za-z0-9._-]{2,}/g, '[mention]');
}

/** The page title is repeated as an H1 in the body; leaving it in would defeat the blind. */
function dropTitleLines(text, title) {
  const needle = String(title || '').trim().toLowerCase();
  if (!needle) return text;
  return text
    .split('\n')
    .filter((line) => line.trim().toLowerCase() !== needle)
    .join('\n');
}

function metricPrescore(doc, page, now) {
  const sentences = doc.sentences;
  const avg = sentences.length ? doc.words / sentences.length : 0;
  const numbers = (doc.text.match(/\b\d+(?:[.,]\d+)?\s?(ms|s|sec|min|h|hours?|days?|%|MB|GB|KB|개|명|원|일|시간)\b/gi) || []).length;
  const external = doc.links.filter((l) => /^https?:\/\//i.test(l.href)).length;
  const age = page.lastUpdated ? Math.floor((now - new Date(page.lastUpdated).getTime()) / 86400000) : null;
  const headings = doc.headings.length;
  const clamp = (n) => Math.max(1, Math.min(5, Math.round(n)));
  return {
    clarity: sentences.length ? clamp(avg === 0 ? 1 : avg <= 15 ? 5 : avg <= 20 ? 4 : avg <= 25 ? 3 : avg <= 32 ? 2 : 1) : null,
    specificity: clamp(1 + numbers / 3),
    verifiability: clamp(1 + external),
    completeness: clamp(5 - doc.placeholders.length),
    freshness: age === null ? null : clamp(age <= 90 ? 5 : age <= 180 ? 4 : age <= 365 ? 3 : age <= 730 ? 2 : 1),
    navigability: clamp(headings / 2),
  };
}

export const RUBRIC = {
  version: '1.0',
  instruction: [
    'You are scoring anonymised documentation candidates. Do not try to guess the author, team, product, or date of any candidate.',
    'Score each dimension 1–5 using the anchors. Quote one short evidence line from the candidate for every score.',
    'If you recognise a candidate and could name its source, stop, say so, and ask for a re-blind before scoring.',
    'Do not reward length, formatting volume, or confidence of tone by themselves.',
  ],
  dimensions: [
    { id: 'answerability', label: 'Answers the question in the first screen', weight: 3, anchors: { 1: 'Buries the answer or never gives one', 3: 'Answer appears after background', 5: 'One sentence answer in the first paragraph' } },
    { id: 'clarity', label: 'Readable without the author in the room', weight: 2, anchors: { 1: 'Dense, ambiguous, unexplained jargon', 3: 'Understandable with effort', 5: 'Short sentences, terms defined on first use' } },
    { id: 'specificity', label: 'Concrete and actionable', weight: 3, anchors: { 1: 'Generic advice, no specifics', 3: 'Some concrete detail', 5: 'Numbers, limits, owners, and next steps named' } },
    { id: 'verifiability', label: 'Claims can be checked', weight: 3, anchors: { 1: 'No sources', 3: 'Some links, unclear relevance', 5: 'Every claim traceable to a source' } },
    { id: 'completeness', label: 'Nothing left open', weight: 2, anchors: { 1: 'Placeholders or missing steps', 3: 'Minor gaps', 5: 'Complete for the stated purpose' } },
    { id: 'freshness', label: 'Still true today', weight: 2, anchors: { 1: 'Clearly outdated', 3: 'Likely current but unverified', 5: 'Reviewed recently, review date stated' } },
    { id: 'navigability', label: 'Findable and skimmable', weight: 1, anchors: { 1: 'Wall of text', 3: 'Some structure', 5: 'Clear sections, lists, and links' } },
  ],
  tieBreak: 'If the weighted totals are within 3%, prefer the candidate with the higher answerability score; report the tie explicitly instead of inventing a winner.',
};

/**
 * @param {Array<{id:string,title:string,storage:string,lastUpdated?:string,owner?:string,spaceKey?:string,url?:string}>} candidates
 * @param {{now?:Date, focus?:string, includeMapping?:boolean, excerptChars?:number}} options
 */
export function blindCompare(candidates, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  if (!Array.isArray(candidates) || candidates.length < 2) {
    throw new Error('blindCompare needs at least two candidates');
  }
  if (candidates.length > 4) throw new Error('blindCompare accepts at most four candidates');

  const prepared = candidates.map((page) => {
    const doc = parseStorage(page.storage || '');
    return {
      page,
      doc,
      shingleSet: shingles(tokens(doc.text)),
    };
  });

  const labels = ['A', 'B', 'C', 'D'];
  const packets = prepared.map((item, index) => {
    const excerptChars = options.excerptChars || 1200;
    return {
      label: `Candidate ${labels[index]}`,
      excerpt: redact(dropTitleLines(item.doc.text, item.page.title)).slice(0, excerptChars),
      facts: {
        words: item.doc.words,
        headings: item.doc.headings.length,
        links: item.doc.links.length,
        tables: item.doc.tables,
        placeholders: item.doc.placeholders.length,
      },
      metricPrescore: metricPrescore(item.doc, item.page, now),
    };
  });

  const duplicates = [];
  for (let i = 0; i < prepared.length; i += 1) {
    for (let j = i + 1; j < prepared.length; j += 1) {
      const sim = jaccard(prepared[i].shingleSet, prepared[j].shingleSet);
      duplicates.push({
        pair: `Candidate ${labels[i]} ↔ Candidate ${labels[j]}`,
        similarity: Number(sim.toFixed(3)),
        verdict: sim >= 0.6 ? 'near-duplicate' : sim >= 0.3 ? 'heavy overlap' : 'distinct',
      });
    }
  }

  const result = {
    mode: 'zero-label-blind',
    focus: options.focus || null,
    rubric: RUBRIC,
    candidates: packets,
    duplicateRisk: duplicates,
    scoring: {
      weights: Object.fromEntries(RUBRIC.dimensions.map((d) => [d.id, d.weight])),
      formula: 'weighted average of 1–5 scores (weights above), ties within 3% reported as a tie',
    },
    nextStep: 'Score each dimension for each label, cite evidence, then call contextqa_unblind with the label→page mapping to publish the verdict.',
  };
  if (options.includeMapping) {
    result.mapping = prepared.map((item, index) => ({
      label: `Candidate ${labels[index]}`,
      pageId: item.page.id ? String(item.page.id) : null,
      title: item.page.title || null,
      url: item.page.url || null,
    }));
  }
  return result;
}

/** Score a filled-in rubric sheet and rank labels without revealing identity. */
export function scoreBlindSheet(sheet, rubric = RUBRIC) {
  const weights = Object.fromEntries(rubric.dimensions.map((d) => [d.id, d.weight]));
  const totals = {};
  for (const [label, scores] of Object.entries(sheet || {})) {
    let weighted = 0;
    let weightSum = 0;
    for (const [dim, value] of Object.entries(scores || {})) {
      if (!weights[dim]) continue;
      const num = Number(value);
      if (!Number.isFinite(num) || num < 1 || num > 5) throw new Error(`Invalid score for ${dim}: ${value}`);
      weighted += num * weights[dim];
      weightSum += weights[dim];
    }
    totals[label] = weightSum ? Number((weighted / weightSum).toFixed(3)) : null;
  }
  const ranked = Object.entries(totals).sort((a, b) => (b[1] || 0) - (a[1] || 0));
  const best = ranked[0];
  const second = ranked[1];
  const tie = best && second && best[1] && second[1] && Math.abs(best[1] - second[1]) / best[1] < 0.03;
  return {
    totals,
    ranking: ranked.map(([label, score]) => ({ label, score })),
    winner: tie ? null : best ? best[0] : null,
    tie: Boolean(tie),
    note: tie ? 'Weighted totals are within 3%: report a tie and ask for a second blind instead of forcing a winner.' : null,
  };
}

export function textProfile(storage) {
  const doc = parseStorage(storage || '');
  return { words: countWords(doc.text), sentences: splitSentences(doc.text).length, headings: doc.headings.length };
}
