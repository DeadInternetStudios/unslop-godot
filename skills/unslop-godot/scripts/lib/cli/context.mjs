// Things every command needs: how this tool was called, the version, and how a project
// target reads in a sentence.

import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openProject } from '../project/project.mjs';
import '../rules/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** How the user would type this tool again: the bin name, or node and the script's path. */
export function invocation() {
  const script = process.argv[1] ?? 'unslop.mjs';
  if (basename(script).startsWith('unslop-godot')) return 'unslop-godot';
  const rel = relative(process.cwd(), script);
  return `node ${rel && !rel.startsWith('..') ? rel : script}`;
}

export function packageVersion() {
  try {
    return JSON.parse(readFileSync(join(HERE, '..', '..', '..', '..', '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
}

export function targetNote(project) {
  switch (project.target.source) {
    case 'project.godot': return '(from project.godot)';
    case 'flag': return '(from --godot)';
    case 'godot3': return '(a Godot 3 project: checked against the newest Godot 4)';
    default: return '(project.godot names no version: newest facts)';
  }
}

export function openFromArgs(args) {
  const project = openProject(args._[0] ?? process.cwd(), { godot: args.opts.godot });
  return {
    project,
    ctx: { command: invocation(), targetLabel: project.facts.target.label, targetNote: targetNote(project) },
  };
}
