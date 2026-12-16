// `check`: have the real engine load the project's scripts and scenes, and say what it found in
// this tool's terms. The engine runs on a throw-away copy (askEngine); this file decides what to
// ask, and turns the answer into findings: each engine error is tied to the rule that explains
// it when the scan reports the same line, and an error only the engine saw says so.
//
// A binary older than the project rejects valid newer code ("Identifier not declared" for an
// API the project's version has). Those errors are set aside with the reason, judged by the
// facts for both versions; a newer binary accepts APIs the project's version lacks, which is
// why the scan, not the engine, answers "does this API exist" (see docs/phase0.md).

import { Resolver } from '../analysis/resolver.mjs';
import { Facts } from '../facts.mjs';
import { strictEntries } from './override.mjs';
import { askEngine } from './oracle.mjs';
import { classifyMessage, knownAt, mayNameLineEarly } from './messages.mjs';

/** The project's own scripts, scenes and resources, as paths relative to the project. */
export function filesToCheck(project, { only = null } = {}) {
  const scripts = project.ownScripts().map((f) => f.rel);
  const scenes = project.ownScenes().map((f) => f.rel);
  const all = [...scripts, ...scenes];
  const keep = only ? new Set(only.map((f) => f.replace(/^res:\/\//, '').replace(/^\.\//, ''))) : null;
  const chosen = keep ? all.filter((f) => keep.has(f)) : all;
  return { files: chosen, scripts: chosen.filter((f) => f.endsWith('.gd')).length, scenes: chosen.filter((f) => !f.endsWith('.gd')).length, unknown: keep ? [...keep].filter((f) => !all.includes(f)) : [] };
}

/**
 * Scan findings on a file and line, to say that the engine and the scan agree. A message that
 * `early` names the line before the fault (indentation, on Godot 4.4 and 4.6) also takes the rule's
 * findings on the lines down to the next one with code, which `nextCode(file, line)` gives.
 */
function explainers(scan, nextCode) {
  const byLine = new Map();
  for (const f of scan?.findings ?? []) {
    const key = `${f.file}:${f.line}`;
    (byLine.get(key) ?? byLine.set(key, []).get(key)).push(f.id);
  }
  return (file, line, { early = false, rule = null } = {}) => {
    const ids = [...(byLine.get(`${file}:${line}`) ?? [])];
    if (early && rule) for (let at = line + 1; at <= nextCode(file, line); at++) ids.push(...(byLine.get(`${file}:${at}`) ?? []).filter((id) => id === rule));
    return [...new Set(ids)];
  };
}

/**
 * Scan findings that explain an engine message with no line in it. A shader that does not compile
 * is told as "Shader compilation failed." (no shader, no line), and V007 is the rule for the
 * Godot 3 words that cause it. A file a scene names that is not there is told with the path,
 * and F002 says the same of the same path. A node whose parent is missing is told with the
 * node's name, and F001 says it for the scene.
 */
function linelessExplainers(scan) {
  const findings = scan?.findings ?? [];
  const ids = (pick) => [...new Set(findings.filter(pick).map((f) => f.id))];
  return (file, message) => {
    if (/^Shader compilation failed\b/.test(message)) return ids((f) => f.id === 'V007');
    if (/^Parent path '[^']*' for node '[^']+' has vanished/.test(message)) return ids((f) => f.id === 'F001' && f.file === file);
    const paths = (message.match(/res:\/\/[^\s'"]+/g) ?? []).map((p) => p.replace(/(?::\d+)?[.,;:)]*$/, ''));
    if (!paths.length) return [];
    return ids((f) => f.id === 'F002' && paths.some((p) => f.message.includes(p)));
  };
}

const SENTENCES = {
  newerBinary: (b, target) => `Godot ${b.version} is newer than the project's ${target}: it accepts APIs ${target} does not have, so whether an API exists is answered by the scan, not by this check.`,
  olderBinary: (b, target) => `Godot ${b.version} is older than the project's ${target}: it can reject code ${target} accepts. Errors about names ${target} knows are set aside below.`,
};

/**
 * @param project   an opened Project
 * @param options   binary (as describeBinary gives it), relation ('same' | 'newer' | 'older' | 'unknown'),
 *                  scan (a scanProject result, to link errors to rules), strict, deep, files, timeoutMs, ask
 */
export async function checkProject(project, options) {
  const { binary, relation = 'unknown', scan = null, strict = false, deep = false, files: only = null, timeoutMs = 120_000, ask = askEngine } = options;
  const target = project.facts.target.label;
  const want = filesToCheck(project, { only });
  const result = {
    ran: false, binary: { path: binary.path, version: binary.version, channel: binary.channel }, relation, strict, deep, target,
    files: { scripts: want.scripts, scenes: want.scenes }, requested: want.files, checkedFiles: [], unknownFiles: want.unknown,
    checked: 0, complete: false, timedOut: false, crashed: false, refused: false, ms: 0,
    findings: [], unloaded: [], unbuilt: [], suppressed: [], ignoredDirs: [], notes: [],
  };
  if (!want.files.length) {
    result.notes.push(want.unknown.length ? `None of the requested files is a script or scene of this project: ${want.unknown.join(', ')}.` : 'The project has no scripts or scenes to check.');
    return result;
  }
  if (relation === 'newer') result.notes.push(SENTENCES.newerBinary(binary, target));
  if (relation === 'older') result.notes.push(SENTENCES.olderBinary(binary, target));

  const override = strict ? strictEntries(project.facts.target.minor) : null;
  const asked = await ask(project.root, want.files, { godot: binary.path, timeoutMs, override, warnings: strict, deep });
  result.ran = true;
  Object.assign(result, { timedOut: !!asked.timedOut, crashed: !!asked.crashed, refused: !!asked.refused, ms: asked.ms ?? 0 });
  result.checkedFiles = asked.checked ?? [];
  result.checked = result.checkedFiles.length;
  result.complete = !!asked.finished && !asked.timedOut && !asked.crashed && !asked.refused;
  result.unloaded = asked.unloaded ?? [];
  result.ignoredDirs = asked.ignoredDirs ?? [];
  result.unbuilt = asked.unbuilt ?? [];
  if (asked.refused) result.notes.push(String(asked.raw ?? 'The engine was not started.'));
  if (asked.crashed) result.notes.push('The engine crashed while loading the project, so the results below are partial. No more engine runs are started in this session.');
  else if (asked.timedOut) result.notes.push(`The engine did not finish in ${Math.round(timeoutMs / 1000)} seconds (${result.checked} of ${want.files.length} files were loaded). Raise it with --timeout.`);
  else if (!asked.finished && !asked.refused) result.notes.push(`The engine stopped before it loaded every file (${result.checked} of ${want.files.length}).`);

  // the next line below `line` that has code in it: the engine counts a blank line or a comment as part of the line before
  const nextCode = (file, line) => {
    const script = project.scripts.get(`res://${file}`);
    if (!script) return line + 1;
    const last = script.lineStarts.length;
    let at = line + 1;
    while (at < last && /^\s*(?:#.*)?$/.test(script.lineText(at))) at++;
    return Math.min(at, Math.max(last, line + 1));
  };
  const linked = explainers(scan, nextCode);
  const linkedWithoutLine = linelessExplainers(scan);
  const binaryIdx = relation === 'older' ? Facts.load({ target: binary.version }).index : null;
  const facts = project.facts;
  let resolver = null;
  // The engine class that `self` stands for in a script: what its chain of `extends` ends in.
  const selfClass = (file) => {
    const script = project.scripts.get(`res://${file}`);
    if (!script) return null;
    resolver ??= new Resolver(project);
    return resolver.chain(script.model).native;
  };
  const keep = (level, e) => {
    const { rule, name, cls } = classifyMessage(e.message, { facts, resolveBase: () => selfClass(e.file) });
    if (binaryIdx !== null && name && knownAt(facts, name, facts.index, { base: cls }) && !knownAt(facts, name, binaryIdx, { base: cls })) {
      result.suppressed.push({ file: e.file, line: e.line ?? null, message: e.message, reason: `${name} exists in Godot ${target} but not in the older binary (${binary.version})` });
      return;
    }
    let line = e.line ?? null;
    // Godot 4.3 points at the previous statement, or line zero before the first.
    // The message alone can also mean an unrelated top-level expression.
    if (line !== null && /^4\.3(?:\.|$)/.test(binary.version) && e.message === 'Unexpected "Identifier" in class body.') {
      const next = nextCode(e.file, line);
      const script = project.scripts.get(`res://${e.file}`);
      if (script && /^\s*(?:export|onready|tool)\b/.test(script.lineText(next)) && linked(e.file, next).includes('V002')) line = next;
    }
    const explainedBy = line ? linked(e.file, line, { early: mayNameLineEarly(e.message), rule }) : linkedWithoutLine(e.file, e.message);
    result.findings.push({ source: 'engine', level, file: e.file, line, message: e.message, rule: explainedBy[0] ?? rule, explainedBy, name });
  };
  for (const e of asked.errors ?? []) keep('error', e);
  for (const e of asked.warnings ?? []) keep('warning', e);
  for (const e of asked.problems ?? []) keep(e.level, { ...e, line: null });
  for (const s of asked.suppressed ?? []) result.suppressed.push(s);

  // A file the engine could not load with no message of its own still has to be mentioned.
  for (const file of result.unloaded) {
    const said = result.findings.some((f) => f.file === file && f.level === 'error') || result.suppressed.some((s) => s.file === file);
    if (!said) {
      result.findings.push({ source: 'engine', level: 'error', file, line: null, message: 'The engine could not load this file, and printed no reason.', rule: null, explainedBy: [], name: null });
    }
  }
  result.findings.sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
  return result;
}

/**
 * What the scan found at error level on the checked files that the engine said nothing about.
 * The engine does not look for most of these (a member that does not exist on a typed object
 * fails only when the line runs), which is why the scan exists.
 */
export function engineSilent(check, scan) {
  if (!scan) return [];
  const asked = new Set(check.requested);
  const flagged = new Set(check.findings.filter((f) => f.line).map((f) => `${f.file}:${f.line}`));
  return scan.findings.filter((f) => f.severity === 'error' && asked.has(f.file) && !flagged.has(`${f.file}:${f.line}`));
}

export function summarize(check) {
  const errors = check.findings.filter((f) => f.level === 'error');
  const warnings = check.findings.filter((f) => f.level === 'warning');
  return { errors: errors.length, warnings: warnings.length, onlyEngine: errors.filter((f) => !f.explainedBy.length).length };
}
