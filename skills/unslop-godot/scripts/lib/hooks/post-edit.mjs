// After an agent edits a Godot file: scan that one file for the mistakes that are certain, and
// tell the agent at once, so it fixes them in its next step instead of the next review.
//
// It speaks only about errors the scanner is sure of (confidence "high"), once for each finding
// in a session, so a model that cannot fix one is not nagged in a loop. The list is the problems in
// the files that were just edited; a problem somewhere else (the project's main scene, another
// script) is named on one line below it, as not part of this edit. It stays silent for every file
// that is not Godot code, for a project that turned it off, and for any failure of its own.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { typedPath } from '../cli/context.mjs';
import { scanProject } from '../engine/scan.mjs';
import { findProjectRoot, openProject } from '../project/project.mjs';
import '../rules/index.mjs';
import { editedFiles, sessionOf } from './payload.mjs';

export const EXTENSIONS = new Set(['.gd', '.tscn', '.tres', '.gdshader', '.gdshaderinc']);
const OUT_OF_BOUNDS = new Set(['addons', '.godot']);
const SHOWN = 6;
const ELSEWHERE = 3;
const KEEP_SESSIONS = 20;
const KEEP_SAID = 400;
const DAY = 24 * 60 * 60 * 1000;

const extensionOf = (file) => {
  const dot = basename(file).lastIndexOf('.');
  return dot < 0 ? '' : basename(file).slice(dot).toLowerCase();
};

/** `{ root, rel }` when the file is Godot code of a project and not a plugin's or the editor's, else null. */
export function godotFile(file) {
  if (!EXTENSIONS.has(extensionOf(file))) return null;
  const root = findProjectRoot(dirname(file));
  if (!root) return null;
  const rel = relative(root, file);
  if (!rel || rel.startsWith('..')) return null;
  const parts = rel.split(sep);
  if (OUT_OF_BOUNDS.has(parts[0])) return null;
  return { root, rel: parts.join('/') };
}

/** Where what was said is kept: the host's data folder for the plugin when it gives one, else the temp folder. */
export function stateFolder(env = process.env) {
  return env.CLAUDE_PLUGIN_DATA || env.CURSOR_PLUGIN_DATA || join(tmpdir(), 'unslop-godot-hook');
}

const stateFile = (folder, root) => join(folder, `said-${createHash('sha1').update(root).digest('hex').slice(0, 12)}.json`);

function loadState(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && data.sessions && typeof data.sessions === 'object' ? data : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
}

function saveState(file, state) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(state));
    renameSync(temp, file);
  } catch {
    // an unwritable folder means the hook may repeat itself, not that it fails
  }
}

const keyOf = (f) => createHash('sha1').update(`${f.id}|${f.file}|${f.evidence}`).digest('hex').slice(0, 16);

/**
 * The text the agent reads: what is wrong, where (the path from the project folder, the whole message),
 * and the command for each rule. `findings` are the problems in the files that were edited. `elsewhere` are
 * problems in other files of the project: they get one line, because they are not part of this edit.
 */
export function renderProblems(findings, { command, target, single, elsewhere = [] }) {
  const files = [...new Set(findings.map((f) => f.file))];
  const noun = findings.length === 1 ? 'problem' : 'problems';
  const where = files.length === 1 ? `in ${files[0]}` : `in ${files.length} files`;
  const lines = [`unslop-godot: ${findings.length} ${noun} ${where} (target Godot ${target})`];
  const shown = findings.slice(0, SHOWN);
  for (const f of shown) {
    const at = files.length === 1 ? `${String(f.line).padStart(3)}:` : `${f.file}:${f.line}:`;
    lines.push(`  ${at} ${f.id} ${f.message}`);
  }
  if (findings.length > SHOWN) lines.push(`  …and ${findings.length - SHOWN} more: ${command} scan --files ${typedPath(single ?? files.join(','))}`);
  lines.push(`Fix these before you continue. Details: ${command} explain ${[...new Set(shown.map((f) => f.id))].join(' ')}`);
  if (elsewhere.length) {
    const named = elsewhere.slice(0, ELSEWHERE).map((f) => `${f.file}:${f.line} ${f.id}`).join(', ');
    const more = elsewhere.length > ELSEWHERE ? `, and ${elsewhere.length - ELSEWHERE} more` : '';
    lines.push(`Also open, not from this edit: ${named}${more}. Leave ${elsewhere.length === 1 ? 'it' : 'them'} unless the user asks; ${command} scan lists ${elsewhere.length === 1 ? 'it' : 'them'}.`);
  }
  return lines.join('\n');
}

/**
 * @param payload  what the host sent (see payload.mjs)
 * @returns `{ context, skipped, findings }`: `context` is the text for the agent, or null; `skipped`
 *          says why nothing was scanned, for tests and for UNSLOP_HOOK_DEBUG.
 */
export function postEdit(payload, { command, cwd = process.cwd(), folder = stateFolder(), now = Date.now() } = {}) {
  const files = editedFiles(payload, cwd).map(godotFile).filter(Boolean);
  if (!files.length) return { context: null, skipped: 'not a Godot file', findings: [] };

  const byRoot = new Map();
  for (const f of files) byRoot.set(f.root, [...(byRoot.get(f.root) ?? []), f.rel]);
  const found = [];
  let target = null;
  for (const [root, rels] of byRoot) {
    const project = openProject(root);
    if (project.userConfig?.hook === 'off') continue;
    const scan = scanProject(project, { files: rels, minConfidence: 'high', spill: true });
    target ??= project.facts.target.label;
    for (const finding of scan.findings) if (finding.severity === 'error' && finding.confidence === 'high') found.push({ ...finding, root });
  }
  if (!found.length) return { context: null, skipped: target ? 'nothing certain' : 'turned off', findings: [] };

  // What was said already in this session is not said again.
  const session = sessionOf(payload);
  const root = [...byRoot.keys()][0];
  const file = stateFile(folder, root);
  const state = loadState(file);
  const mine = state.sessions[session] ?? { at: now, said: [] };
  const said = new Set(mine.said);
  const fresh = found.filter((f) => !said.has(keyOf(f)));
  // The problems in the edited files are the news. Those in other files are told with them, once, and never alone: an edit that
  // did not make a problem has nothing to answer for, and a message about the project's main scene is no reply to a one-line change.
  const edited = new Set(files.map((f) => `${f.root}\0${f.rel}`));
  const own = fresh.filter((f) => edited.has(`${f.root}\0${f.file}`));
  const elsewhere = own.length ? fresh.filter((f) => !own.includes(f)) : [];
  const told = [...own, ...elsewhere];
  mine.at = now;
  mine.said = [...mine.said, ...told.map(keyOf)].slice(-KEEP_SAID);
  state.sessions[session] = mine;
  const kept = Object.entries(state.sessions).filter(([, v]) => now - v.at < DAY).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP_SESSIONS);
  state.sessions = Object.fromEntries(kept);
  saveState(file, state);
  if (!fresh.length) return { context: null, skipped: 'already said', findings: found };
  if (!own.length) return { context: null, skipped: 'nothing in the edited files', findings: found };

  const single = files.length === 1 ? files[0].rel : null;
  return { context: renderProblems(own, { command, target, single, elsewhere }), skipped: null, findings: own };
}

