import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_FACTS_DIR, Facts } from '../../facts.mjs';
import { snakeKeys } from '../../schema.mjs';
import { parseArgs } from '../args.mjs';
import { packageVersion, quickTarget } from '../context.mjs';
import { io } from '../io.mjs';
import { pluralize } from '../format.mjs';

const USAGE = 'Usage: unslop-godot facts [--godot <ver>] [--json]\n  Shows which Godot versions the facts cover, with the size of each class reference.\n';

/** One row per Godot version: what the generated class reference held at that tag. */
export function factsReport(target) {
  const manifest = JSON.parse(readFileSync(join(DEFAULT_FACTS_DIR, 'manifest.json'), 'utf8'));
  const facts = Facts.load({ target: target ?? undefined });
  const counts = new Map(manifest.counts.map((c) => [c.version, c]));
  const versions = manifest.versions.map((v) => ({
    id: v.id,
    tag: v.tag,
    classes: counts.get(v.id)?.classes ?? null,
    symbols: counts.get(v.id)?.symbols ?? null,
    deprecated: counts.get(v.id)?.deprecated ?? null,
    commit: manifest.sourceCommits?.[v.tag] ?? null,
  }));
  return {
    tool: 'unslop-godot',
    version: packageVersion(),
    facts: {
      source: manifest.source,
      generator: manifest.generator,
      generatorHash: manifest.generatorHash,
      first: versions[0].id,
      last: versions[versions.length - 1].id,
      count: versions.length,
      target: facts.target.label,
      answeringWith: facts.versions[facts.target.index].id,
      known: facts.target.known,
      nearest: facts.target.nearest ?? null,
      versions,
    },
  };
}

export function factsCommand(argv) {
  const args = parseArgs(argv, { flags: ['json', 'update'], known: ['godot', 'project', 'json', 'update'] });
  if (args._.length) {
    io.err(USAGE);
    return 2;
  }
  if (args.opts.update) {
    io.err('unslop-godot facts --update: this copy does not download anything. New Godot versions arrive with a new release of the skill, which a repository workflow prepares from the engine source. Update the skill to get them.\n');
    return 2;
  }
  const target = quickTarget(args);
  const report = factsReport(target.version);
  if (args.opts.json) {
    io.out(`${JSON.stringify(snakeKeys(report), null, 2)}\n`);
    return 0;
  }
  const f = report.facts;
  const out = [];
  out.push(`Facts for Godot ${f.first} to ${f.last}: ${pluralize(f.count, 'version')}, generated from the engine source (${f.source}) by ${f.generator}, hash ${f.generatorHash}.`);
  const width = Math.max(...f.versions.map((v) => v.id.length));
  for (const v of f.versions) {
    const here = f.answeringWith === v.id ? '  <- answers for the target' : '';
    out.push(`  ${v.id.padEnd(width)}  ${String(v.classes).padStart(5)} classes  ${String(v.symbols).padStart(6)} symbols  ${String(v.deprecated).padStart(4)} deprecated  ${(v.commit ?? '').slice(0, 9)}${here}`);
  }
  if (target.source === 'none') out.push('No project here and no --godot: unslop-godot answers for the newest version.');
  else if (f.known === false) out.push(`Godot ${f.target} is not covered, so answers use ${f.nearest}.`);
  else out.push(`Answering for Godot ${f.target}${target.source === 'flag' ? ' (from --godot)' : ' (from project.godot)'}.`);
  io.out(`${out.join('\n')}\n`);
  return 0;
}
