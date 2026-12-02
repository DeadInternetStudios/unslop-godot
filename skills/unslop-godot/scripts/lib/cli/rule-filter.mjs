// `--only`, `--rules` and `--skip` name rules. A name that matches no rule is a typo, and a typo must
// not read as a clean project: the scan would run with the wrong rules, or none, and find nothing.

import { ruleList } from '../rule-index.mjs';
import { idMatches } from '../rules/registry.mjs';
import { nearest } from '../util/distance.mjs';
import { invocation } from './context.mjs';

/** What is wrong with the first pattern of `--flag` that no rule that scans answers to, or null. */
function problemWith(flag, patterns, rules) {
  const shipped = rules.filter((r) => r.status === 'shipped').map((r) => r.id);
  for (const pattern of patterns ?? []) {
    if (shipped.some((id) => idMatches(pattern, id))) continue;
    const given = `--${flag} ${pattern}`;
    const written = rules.find((r) => r.id === pattern);
    if (written) return `${given}: ${pattern} is written down, but no rule scans for it yet (${written.status}). Run ${invocation()} rules --all to list them.`;
    if (/[*?]/.test(pattern)) return `${given}: no rule has an ID like that. Run ${invocation()} rules to list them.`;
    const [close] = nearest(pattern, shipped, { limit: 1 });
    return `${given}: no rule has that ID.${close ? ` Did you mean ${close}?` : ''} Run ${invocation()} rules to list them.`;
  }
  return null;
}

/** Throw an Error that names the rule filter that matches nothing. */
export function checkRuleFilters(args) {
  const rules = ruleList();
  for (const flag of ['only', 'rules', 'skip']) {
    const problem = problemWith(flag, args.opts[flag], rules);
    if (problem) throw new Error(problem);
  }
}
