import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_FACTS_DIR } from '../../facts.mjs';
import { allRules, idMatches } from '../../rules/registry.mjs';
import { nearest } from '../../util/distance.mjs';
import { parseArgs } from '../args.mjs';
import { wrapText } from '../format.mjs';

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
    severity: rule.severity,
    confidence: rule.confidence,
    tier: rule.tier,
    summary: rule.summary,
    why: rule.why,
    example: examples()[rule.id] ?? null,
  };
}

export function explain(argv) {
  const args = parseArgs(argv, { flags: ['json'], known: ['json'] });
  if (!args._.length) {
    process.stderr.write('Usage: unslop-godot explain <rule id>...   (unslop-godot rules lists them)\n');
    return 2;
  }
  const rules = allRules();
  const found = [];
  const missing = [];
  for (const raw of args._) {
    const want = raw.toUpperCase();
    const hits = rules.filter((r) => r.id === want || idMatches(want, r.id));
    if (hits.length) found.push(...hits);
    else missing.push(raw);
  }
  for (const m of missing) {
    const close = nearest(m.toUpperCase(), rules.map((r) => r.id), { limit: 3 });
    process.stderr.write(`unslop-godot: no rule called ${m}.${close.length ? ` Did you mean ${close.join(' or ')}?` : ''} unslop-godot rules lists them.\n`);
  }
  if (!found.length) return 2;
  const list = found.map(explainRule);
  if (args.opts.json) {
    process.stdout.write(`${JSON.stringify(list.length === 1 ? list[0] : list, null, 2)}\n`);
    return missing.length ? 2 : 0;
  }
  const out = [];
  for (const r of list) {
    out.push(`${r.id}  ${r.title}`);
    out.push(`${r.severity}, confidence ${r.confidence}, fix: ${TIER_WORD[r.tier] ?? r.tier}`);
    out.push('', wrapText(r.summary, 92));
    out.push('', wrapText(`Why it breaks: ${r.why}`, 92));
    const ex = r.example;
    if (ex) {
      out.push('', 'Example:');
      for (const line of ex.code) out.push(`    ${line}`);
      if (ex.message) out.push('', wrapText(`The scanner says: ${ex.message}`, 92));
      if (ex.fix?.before?.length || ex.fix?.after?.length) {
        out.push('', `The ${ex.fix.tier === 'auto' ? 'automatic' : 'review-tier'} fix:`);
        for (const line of ex.fix.before) out.push(`    - ${line}`);
        for (const line of ex.fix.after) out.push(`    + ${line}`);
      } else if (ex.fix?.note) {
        out.push('', wrapText(`The fix: ${ex.fix.note}`, 92));
      }
      for (const d of ex.docs ?? []) out.push('', `Docs: ${d}`);
    }
    out.push('', '');
  }
  process.stdout.write(`${out.join('\n').trimEnd()}\n`);
  return missing.length ? 2 : 0;
}
