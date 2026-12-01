// Show a set of file changes as a unified diff, one file after another.

import { formatUnified, unifiedHunks } from '../fix/diff.mjs';

/**
 * @param entries  [{ rel, before, after, labels: ['V001 line 1', ...] }]
 */
export function renderChanges(entries, { colorize = false, context = 2 } = {}) {
  const dim = (s) => (colorize ? `\u001b[2m${s}\u001b[0m` : s);
  const out = [];
  for (const e of entries) {
    out.push(dim(`${e.rel}: ${e.labels.join(', ')}`));
    out.push(formatUnified(e.rel, unifiedHunks(e.before, e.after, { context }), { colorize }));
    out.push('');
  }
  return out.join('\n');
}

export function entriesFromPlan(plan) {
  return plan.files.map((f) => ({ rel: f.rel, before: f.before, after: f.after, labels: f.applied.map((a) => `${a.id} line ${a.line}`) }));
}

export function entriesFromResult(result) {
  return result.files.map((f) => ({
    rel: f.rel,
    before: f.before,
    after: f.after,
    labels: result.applied.filter((a) => a.file === f.rel).map((a) => `${a.id} line ${a.line}`),
  }));
}
