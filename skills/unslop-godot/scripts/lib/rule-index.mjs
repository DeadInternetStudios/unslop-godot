// Every rule the two design documents name, and what this tool does about each one. The scanner has
// `shipped` rules. The rest are written down with the kind of check they need, so nobody has to guess
// what the scanner leaves alone: `explain` and `rules --all` say it, and the catalog lists them.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_FACTS_DIR } from './facts.mjs';
import { allRules } from './rules/registry.mjs';

/** What a rule's status means, in the words `rules` prints. Order is the order of the counts. */
export const STATUS_MEANING = {
  shipped: 'a rule scans for it',
  covered: 'another rule reports the same mistake',
  planned: 'a scanner can check it from the code, the scenes or the project, and no rule does yet',
  engine: 'only the engine can tell: `check` shows what the engine prints',
  checklist: 'it takes judgment: the review checklist and the page for its area describe it',
  reference: 'background that no check applies to',
};
export const STATUSES = Object.keys(STATUS_MEANING);

/**
 * What a level of confidence asks of a reader. `high` needs no words: the finding is wrong as written.
 * The sheet marks `medium` as (likely) and `context` as (context); `judgment` findings are the Advisories.
 */
export const CONFIDENCE_MEANS = {
  medium: 'likely wrong: read the code before you act',
  context: 'wrong or fine depending on the rest of the game: read the code before you act',
  judgment: 'an opinion about the design, not a bug',
};

/** The words after "confidence" on a rule's page: the level, and for any level but `high` what it asks of the reader. */
export const confidenceLine = (level) => (CONFIDENCE_MEANS[level] ? `${level} (${CONFIDENCE_MEANS[level]})` : level);

/**
 * The line above the fix an example shows. A rule's tier is the most careful one any of its cases has,
 * so the case shown can be a lighter tier, and the line says so instead of seeming to disagree with the rule's.
 */
export function fixHeading(ruleTier, fixTier) {
  const kind = fixTier === 'auto' ? 'automatic' : 'review-tier';
  return fixTier === ruleTier ? `The ${kind} fix:` : `The ${kind} fix for this case (other cases of the rule are ${ruleTier}-tier):`;
}

const STATIC_KINDS = new Set(['pattern', 'facts', 'scene', 'project']);

let CACHE = null;

/** The documents' rules, as the build tool wrote them. */
export function loadRuleIndex(dir = DEFAULT_FACTS_DIR) {
  if (CACHE?.dir === dir) return CACHE.index;
  const file = join(dir, 'rule-index.json');
  const index = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { rules: [] };
  CACHE = { dir, index };
  return index;
}

/** The status of a rule the documents name that nothing scans for, from what it needs. */
export function statusOf(entry, shippedIds) {
  if (shippedIds.has(entry.id)) return 'shipped';
  if (entry.sameAs && shippedIds.has(entry.sameAs)) return 'covered';
  const kinds = entry.detect ?? [];
  if (!kinds.length) return 'reference';
  if (kinds.some((k) => STATIC_KINDS.has(k))) return 'planned';
  if (kinds.includes('engine')) return 'engine';
  return 'checklist';
}

/**
 * Every rule there is, shipped or not, in the order of its ID: the documents' list, with the shipped
 * rules' own severity, tier and confidence, and any shipped rule the documents do not name.
 */
export function ruleList({ rules = allRules(), index = loadRuleIndex() } = {}) {
  const shipped = new Map(rules.map((r) => [r.id, r]));
  const shippedIds = new Set(shipped.keys());
  const out = new Map();
  for (const entry of index.rules) {
    const own = shipped.get(entry.id);
    out.set(entry.id, {
      id: entry.id,
      family: entry.id[0],
      title: own?.title ?? entry.title,
      status: statusOf(entry, shippedIds),
      severity: own?.severity ?? entry.severity ?? null,
      tier: own?.tier ?? entry.tier ?? null,
      confidence: own?.confidence ?? null,
      detect: entry.detect ?? [],
      ...(entry.sameAs ? { sameAs: entry.sameAs } : {}),
      ...(entry.versions ? { versions: entry.versions } : {}),
    });
  }
  for (const own of rules) {
    if (!out.has(own.id)) out.set(own.id, { id: own.id, family: own.family, title: own.title, status: 'shipped', severity: own.severity, tier: own.tier, confidence: own.confidence, detect: [] });
  }
  return [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** How many rules are in each status, and how the shipped ones split. */
export function ruleCounts(list) {
  const counts = { total: list.length };
  for (const status of STATUSES) counts[status] = list.filter((r) => r.status === status).length;
  const tally = (key) => {
    const out = {};
    for (const r of list) if (r.status === 'shipped') out[r[key]] = (out[r[key]] ?? 0) + 1;
    return out;
  };
  return { ...counts, shipped_by: { severity: tally('severity'), tier: tally('tier'), confidence: tally('confidence'), family: tally('family') } };
}

/** The page under `references/` that explains an area, for a rule nothing scans for. */
export function pageFor(id) {
  const family = id[0];
  const n = Number(id.slice(1));
  const domain = (name) => `domains/${name}.md`;
  switch (family) {
    case 'V': return 'godot3-to-4.md';
    case 'A': case 'T': return domain('gdscript-traps');
    case 'B': case 'S': return domain('architecture');
    case 'C': return domain('math-coordinates');
    case 'D': case 'Y': return domain('physics-movement');
    case 'F': case 'L': return domain('scene-lifecycle');
    case 'G': return domain(n <= 10 ? 'graphics' : n <= 15 ? 'animation' : 'audio');
    case 'H': return domain('graphics');
    case 'I': return domain('input');
    case 'J': return domain('threads-async');
    case 'K': return domain(n <= 6 ? 'resources-data' : 'saving-files');
    case 'M': return domain('multiplayer');
    case 'N': return domain('navigation');
    case 'O': return domain('performance');
    case 'P': return domain(id === 'P002' ? 'physics-movement' : id === 'P004' ? 'graphics' : id === 'P001' ? 'architecture' : 'scene-lifecycle');
    case 'R':
      if (['R004', 'R005', 'R016', 'R017', 'R018'].includes(id)) return domain('signals');
      if (['R001', 'R006'].includes(id)) return domain('physics-movement');
      if (id === 'R002') return domain('input');
      if (id === 'R008') return domain('animation');
      return domain('scene-lifecycle');
    case 'U': return domain('ui');
    case 'W': return domain('tool-editor');
    case 'X': return domain('export-platforms');
    default: return null;
  }
}
