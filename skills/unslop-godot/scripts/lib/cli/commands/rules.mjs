import { allRules } from '../../rules/registry.mjs';
import { parseArgs } from '../args.mjs';

export function rules(argv) {
  const args = parseArgs(argv, { flags: ['json'] });
  const list = allRules().map((r) => ({ id: r.id, family: r.family, title: r.title, severity: r.severity, confidence: r.confidence, tier: r.tier, summary: r.summary }));
  if (args.opts.json) process.stdout.write(`${JSON.stringify(list, null, 2)}\n`);
  else for (const r of list) process.stdout.write(`${r.id.padEnd(5)} ${r.severity.padEnd(8)} ${r.tier.padEnd(6)} ${r.title}\n`);
  return 0;
}
