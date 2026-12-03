import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_FACTS_DIR } from '../../facts.mjs';
import { confidenceLine, fixHeading, pageFor, ruleList, STATUS_MEANING } from '../../rule-index.mjs';
import { allRules, idMatches } from '../../rules/registry.mjs';
import { nearest } from '../../util/distance.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { invocation } from '../context.mjs';
import { wrapText } from '../format.mjs';
import { io } from '../io.mjs';
import { decode, decodeRequest } from './decode.mjs';

const TIER_WORD = {
  auto: 'automatic: `fix` applies it and the code keeps doing the same thing',
  review: 'review: a fix exists and it changes what the code does, so read it first',
  manual: 'manual: it needs a decision, so the finding only describes the fix',
};

let EXAMPLES = null;
function examples() {
  if (EXAMPLES) return EXAMPLES;
  const file = join(DEFAULT_FACTS_DIR, 'examples.json');
  EXAMPLES = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).rules : {};
  return EXAMPLES;
}

/** The rule's own description, with the example the test suite keeps true. */
export function explainRule(rule) {
  return {
    id: rule.id,
    family: rule.family,
    title: rule.title,
    status: 'shipped',
    severity: rule.severity,
    confidence: rule.confidence,
    tier: rule.tier,
    summary: rule.summary,
    why: rule.why,
    detail: rule.detail,
    example: examples()[rule.id] ?? null,
  };
}

/** A rule that the design documents name and no scanner checks: what it is and where to read about it. */
export function explainUnscanned(entry) {
  const page = pageFor(entry.id);
  return {
    id: entry.id,
    family: entry.family,
    title: entry.title,
    status: entry.status,
    meaning: STATUS_MEANING[entry.status],
    severity: entry.severity,
    tier: entry.tier,
    detect: entry.detect,
    ...(entry.sameAs ? { sameAs: entry.sameAs } : {}),
    page: page ? `references/${page}` : null,
  };
}

function unscannedText(r) {
  const out = [`${r.id}  ${r.title}`];
  if (r.status === 'covered') out.push(`Not a rule of its own: ${r.sameAs} reports the same mistake. ${invocation()} explain ${r.sameAs} says what it checks.`);
  else out.push(wrapText(`No rule scans for this: ${STATUS_MEANING[r.status]}.`, 92));
  const facts = [r.severity ? `severity ${r.severity}` : null, r.tier ? `fix tier ${r.tier}` : null, r.detect.length ? `check kind ${r.detect.join(' + ')}` : null].filter(Boolean);
  if (facts.length) out.push(`The design documents rate it: ${facts.join(', ')}.`);
  if (r.page) out.push(`Read ${r.page} for what to look for.`);
  return out.join('\n');
}

const usage = () => `Usage: ${invocation()} explain <rule id>...   (${invocation()} rules lists them)
       ${invocation()} explain "<a message Godot printed>"   or   --log <file>   or   - (standard input)
`;

export async function explain(argv) {
  const args = parseArgs(argv, SPECS.explain);
  const request = decodeRequest(args);
  if (request) return decode(args, request);
  if (!args._.length) {
    io.err(usage());
    return 2;
  }
  const all = ruleList();
  const shipped = new Map(allRules().map((r) => [r.id, r]));
  const found = [];
  const missing = [];
  for (const raw of args._) {
    const want = raw.toUpperCase();
    const hits = all.filter((r) => r.id === want || idMatches(want, r.id));
    if (hits.length) found.push(...hits);
    else missing.push(raw);
  }
  for (const m of missing) {
    const close = nearest(m.toUpperCase(), all.map((r) => r.id), { limit: 3 });
    io.err(`unslop-godot: no rule called ${m}.${close.length ? ` Did you mean ${close.join(' or ')}?` : ''} Run ${invocation()} rules to list them.\n`);
  }
  if (!found.length) return 2;
  const list = found.map((r) => (shipped.has(r.id) ? explainRule(shipped.get(r.id)) : explainUnscanned(r)));
  if (args.opts.json) {
    io.out(`${JSON.stringify(list.length === 1 ? list[0] : list, null, 2)}\n`);
    return missing.length ? 2 : 0;
  }
  const out = [];
  for (const r of list) {
    if (r.status && r.status !== 'shipped') {
      out.push(unscannedText(r), '', '');
      continue;
    }
    out.push(`${r.id}  ${r.title}`);
    out.push(`${r.severity}, confidence ${confidenceLine(r.confidence)}, fix: ${TIER_WORD[r.tier] ?? r.tier}`);
    out.push('', wrapText(r.summary, 92));
    out.push('', wrapText(`Why it breaks: ${r.why}`, 92));
    if (r.detail) out.push('', wrapText(`Details: ${r.detail}`, 92));
    const ex = r.example;
    if (ex) {
      out.push('', 'Example:');
      for (const line of ex.code) out.push(`    ${line}`);
      if (ex.message) out.push('', wrapText(`The scanner says: ${ex.message}`, 92));
      if (ex.fix?.before?.length || ex.fix?.after?.length) {
        out.push('', fixHeading(r.tier, ex.fix.tier));
        for (const line of ex.fix.before) out.push(`    - ${line}`);
        for (const line of ex.fix.after) out.push(`    + ${line}`);
      } else if (ex.fix?.note) {
        out.push('', wrapText(`The fix: ${ex.fix.note}`, 92));
      }
      for (const d of ex.docs ?? []) out.push('', `Docs: ${d}`);
    }
    out.push('', '');
  }
  io.out(`${out.join('\n').trimEnd()}\n`);
  return missing.length ? 2 : 0;
}
