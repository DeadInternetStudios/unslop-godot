import { findGodotBinaries, namedSkipSentences } from '../../engine/oracle.mjs';
import { Facts } from '../../facts.mjs';
import { findProjectRoot, openProject } from '../../project/project.mjs';
import { snakeKeys } from '../../schema.mjs';
import { binaryName, resolveVersions } from '../../version.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { packageVersion } from '../context.mjs';
import { io } from '../io.mjs';

const FROM = {
  'project.godot': 'from project.godot',
  flag: 'from --godot',
  'unslop.toml': 'from .unslop.toml',
  godot3: 'a Godot 3 project',
  default: 'project.godot names no version: the newest facts',
};

/** What this command found, for the people who read it and for `--json`. */
export function versionReport(args, start = process.cwd()) {
  const wanted = args._[0] ?? args.opts.project ?? start;
  const root = findProjectRoot(wanted);
  const project = root ? openProject(root, { godot: args.opts.godot }) : null;
  // `--binary` names the one engine to use: nothing else is looked for.
  const named = args.opts.binary ?? project?.userConfig?.godotPath;
  const skipped = [];
  const binaries = findGodotBinaries({ explicit: named, search: !named, onSkip: (path, why) => skipped.push({ path, why }) });
  const facts = project?.facts ?? Facts.load({ target: args.opts.godot });
  const found = resolveVersions({ project, binaries });
  return { tool: 'unslop-godot', version: packageVersion(), facts: { first: facts.versions[0].id, last: facts.versions[facts.versions.length - 1].id, count: facts.versions.length, target: facts.target.label, known: facts.target.known, nearest: facts.target.nearest ?? null }, ...found, skipped };
}

export function version(argv) {
  const args = parseArgs(argv, SPECS.version);
  const r = versionReport(args);
  if (args.opts.json) {
    io.out(`${JSON.stringify(snakeKeys(r), null, 2)}\n`);
    return 0;
  }
  const out = [];
  out.push(`unslop-godot ${r.version}`);
  out.push('');
  const p = r.project;
  if (!p) {
    out.push('project  none: no project.godot at or above here.');
    out.push(`target   ask which Godot version the code is for. If nobody knows, the newest (${r.facts.last}) is assumed and the report says so.`);
  } else {
    out.push(`project  ${p.name ? `${p.name}  ` : ''}${p.root}`);
    out.push(`target   Godot ${p.target}  (${FROM[p.targetSource] ?? p.targetSource}${p.declared ? `, config/features "${p.declared}"` : ''}${p.configVersion ? `, config_version ${p.configVersion}` : ''})`);
    const extras = [p.renderer, p.csharp ? 'C# present' : null].filter(Boolean);
    if (extras.length) out.push(`         ${extras.join(', ')}`);
  }
  const f = r.facts;
  out.push(`facts    Godot ${f.first} to ${f.last} (${f.count} versions)${f.known === false ? `; the target is not covered, answering for ${f.nearest}` : ''}`);
  if (!r.binaries.length) {
    const named = namedSkipSentences(r.skipped);
    out.push(`binary   none found.${named.length ? ` ${named.join(' ')}` : ''} Set GODOT_BIN, or pass --binary <path>, to let the engine check the code.`);
  } else {
    for (const b of r.binaries) {
      const used = r.chosen && b.path === r.chosen.path ? '  <- used for engine checks' : '';
      out.push(`binary   ${binaryName(b)}${used}\n         ${b.path}`);
    }
    for (const sentence of namedSkipSentences(r.skipped)) out.push(`binary   ${sentence}`);
  }
  out.push('');
  out.push(r.mismatch);
  for (const note of p?.notes ?? []) out.push(note);
  out.push(`engine check: ${r.engineCheck}`);
  io.out(`${out.join('\n')}\n`);
  return 0;
}
