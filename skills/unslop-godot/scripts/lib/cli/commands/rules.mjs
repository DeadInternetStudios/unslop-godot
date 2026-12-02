import { pageFor, ruleCounts, ruleList, STATUS_MEANING, STATUSES } from '../../rule-index.mjs';
import { allRules } from '../../rules/registry.mjs';
import { snakeKeys } from '../../schema.mjs';
import { parseArgs } from '../args.mjs';
import { packageVersion } from '../context.mjs';
import { wrapText } from '../format.mjs';
import { io } from '../io.mjs';

/** How the footer names each status of a rule nothing scans for. */
const FOOTER_WORD = {
  planned: 'planned',
  covered: 'covered by another rule',
  engine: 'for the engine to tell',
  checklist: 'for the review checklist',
  reference: 'background',
};

/** Rules with the details that `--json` carries: the summary of a shipped rule, the page that explains an unshipped one. */
function detailed(list) {
  const shipped = new Map(allRules().map((r) => [r.id, r]));
  return list.map((r) => {
    const rule = shipped.get(r.id);
    return rule ? { ...r, summary: rule.summary } : { ...r, page: pageFor(r.id) ? `references/${pageFor(r.id)}` : null };
  });
}

export function rules(argv) {
  const args = parseArgs(argv, { flags: ['json', 'all'], known: ['json', 'all', 'status', 'family'], multi: ['status', 'family'] });
  const wantStatus = args.opts.status ?? [];
  const wantFamily = (args.opts.family ?? []).map((f) => f.toUpperCase());
  for (const s of wantStatus) {
    if (!STATUSES.includes(s)) throw new Error(`--status takes ${STATUSES.slice(0, -1).join(', ')} or ${STATUSES.at(-1)}, not "${s}".`);
  }
  const everything = ruleList();
  const counts = ruleCounts(everything);
  const showAll = !!args.opts.all || wantStatus.length > 0;
  let list = everything;
  if (wantStatus.length) list = list.filter((r) => wantStatus.includes(r.status));
  else if (!showAll && !args.opts.json) list = list.filter((r) => r.status === 'shipped');
  if (wantFamily.length) list = list.filter((r) => wantFamily.includes(r.family));

  if (args.opts.json) {
    io.out(`${JSON.stringify(snakeKeys({ tool: packageVersion(), counts, statuses: STATUS_MEANING, rules: detailed(list) }), null, 2)}\n`);
    return 0;
  }

  const lines = [];
  for (const r of list) {
    const status = showAll ? `${r.status.padEnd(9)} ` : '';
    lines.push(`${r.id.padEnd(5)} ${status}${(r.severity ?? '-').padEnd(8)} ${(r.tier ?? '-').padEnd(6)} ${r.title}`);
  }
  if (!list.length) lines.push('No rule matches that.');
  io.out(`${lines.join('\n')}\n`);
  if (!showAll) {
    const rest = STATUSES.filter((s) => s !== 'shipped' && counts[s]).map((s) => `${counts[s]} ${FOOTER_WORD[s]}`);
    const more = counts.total - counts.shipped;
    const note = `${counts.shipped} rules scan your code. ${more} more are written down and do not scan yet: ${rest.join(', ')}. unslop-godot rules --all lists them.`;
    io.out(`\n${wrapText(note, 100)}\n`);
  }
  return 0;
}
