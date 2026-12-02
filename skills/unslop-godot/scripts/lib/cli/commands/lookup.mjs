import { Facts } from '../../facts.mjs';
import { lookup as lookupName } from '../../lookup.mjs';
import { snakeKeys } from '../../schema.mjs';
import { parseArgs } from '../args.mjs';
import { quickTarget } from '../context.mjs';
import { io } from '../io.mjs';

const USAGE = 'Usage: unslop-godot lookup <name>... [--godot <ver>] [--json]\n  Names: Node2D, Node2D.position, @export, clamp, move_and_slide, or a Godot 3 name such as KinematicBody2D.\n';

export function lookup(argv) {
  const args = parseArgs(argv, { flags: ['json'], known: ['godot', 'project', 'json'] });
  if (!args._.length) {
    io.err(USAGE);
    return 2;
  }
  const target = quickTarget(args);
  const facts = Facts.load({ target: target.version ?? undefined });
  const results = args._.map((q) => lookupName(q, { facts }));
  if (args.opts.json) {
    io.out(`${JSON.stringify(snakeKeys(results.length === 1 ? results[0] : results), null, 2)}\n`);
    return results.every((r) => r.found) ? 0 : 1;
  }
  const note = facts.target.known === false ? ` (newer than the facts: answering for ${facts.target.nearest})` : '';
  io.out(`Godot ${facts.target.label}${note}${target.source === 'none' ? ' (no project: the newest version)' : ''}\n`);
  for (const r of results) {
    io.out(`\n${r.sentence}\n`);
    if (r.signature) io.out(`  ${r.signature}\n`);
    if (r.note) io.out(`  deprecated: ${r.note}\n`);
    if (r.replacements?.length && r.kind !== 'godot3') io.out(`  use instead: ${r.replacements.map((x) => x.name ?? x).join(', ')}\n`);
  }
  return results.every((r) => r.found) ? 0 : 1;
}
