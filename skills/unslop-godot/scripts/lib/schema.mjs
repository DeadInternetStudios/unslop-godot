// The JSON documents the commands print with --json and the MCP tools return. One shape for a
// finding, whether the scan or the engine found it, so a program (or a model) reads them the same
// way. The fields follow the spec's Appendix A.1; docs/json.md describes them.
//
//   file      "res://player.gd"   how Godot names it
//   path      "player.gd"         relative to the project folder, for tools that open files
//   line, col 1-based; the engine reports no column
//   source    "static" (found by a rule) or "engine" (printed by Godot)

import { createHash } from 'node:crypto';
import { fixKind } from './fix/plan.mjs';
import { unexplained } from './unreadable.mjs';

export const SCHEMA_VERSION = 1;

/** The same finding keeps its id when lines move: it is made from the rule, file, text and message. */
export function stableId(rule, file, evidence, message) {
  return `f-${createHash('sha1').update([rule ?? '', file, evidence ?? '', message].join('\0')).digest('hex').slice(0, 8)}`;
}

const res = (file) => `res://${file}`;

/**
 * `dryRun` becomes `dry_run`: every field name in a document is spelled the same way. Only the
 * names of fields change; strings, numbers and a key that starts with a capital letter (a class
 * name) are left as they are. For the documents whose fields are all fixed names.
 */
export function snakeKeys(value) {
  if (Array.isArray(value)) return value.map(snakeKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [/^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+$/.test(key) ? key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`) : key, snakeKeys(v)]));
}

export function findingJson(f) {
  const kind = fixKind(f);
  const fix = f.fix
    ? { tier: f.fix.tier, kind, recipe: f.fix.note ?? null, auto: kind === 'auto', edits: f.fix.edits?.length ? f.fix.edits.map((e) => ({ start: e.start, end: e.end, text: e.text })) : null }
    : null;
  return {
    id: stableId(f.id, f.file, f.evidence, f.message),
    rule: f.id,
    family: f.family,
    severity: f.severity,
    confidence: f.confidence,
    file: res(f.file),
    path: f.file,
    line: f.line,
    col: f.col,
    end_line: f.endLine,
    end_col: f.endCol,
    evidence: f.evidence,
    message: f.message,
    why: f.why ?? null,
    version_context: f.facts ? snakeKeys(f.facts) : null,
    fix,
    docs: f.docs ?? [],
    source: 'static',
  };
}

export function engineFindingJson(e) {
  return {
    id: stableId(e.rule, e.file, e.name ?? '', e.message),
    rule: e.rule ?? null,
    family: e.rule ? e.rule[0] : null,
    severity: e.level,
    confidence: 'high',
    file: res(e.file),
    path: e.file,
    line: e.line,
    col: null,
    end_line: e.line,
    end_col: null,
    evidence: null,
    message: e.message,
    why: null,
    version_context: null,
    fix: null,
    docs: [],
    source: 'engine',
    explained_by: e.explainedBy ?? [],
  };
}

export function countsOf(findings, extra = {}) {
  const counts = { error: 0, warning: 0, advisory: 0, ...extra };
  for (const f of findings) counts[f.severity] = (counts[f.severity] ?? 0) + 1;
  return counts;
}

/** The `target` object of a document. */
export function targetJson(project) {
  const t = project.target;
  return {
    godot: project.facts.target.label,
    source: t.source,
    inferred: t.source === 'default' || t.source === 'godot3',
    known: project.facts.target.known,
  };
}

/**
 * Two findings that read the same (`OS.window_fullscreen = !OS.window_fullscreen` is found twice on
 * one line) hash to the same id. The first keeps it; each later one gets its place in the hash, so
 * every id in a document names one finding and the ids stay the same from one run to the next.
 */
export function uniqueIds(findings) {
  const seen = new Map();
  for (const f of findings) {
    const n = (seen.get(f.id) ?? 0) + 1;
    seen.set(f.id, n);
    if (n > 1) f.id = `f-${createHash('sha1').update(`${f.id}\0${n}`).digest('hex').slice(0, 8)}`;
  }
  return findings;
}

/**
 * Engine-verified means a check ran on the files as they are now and the engine printed no error,
 * with a binary that is not older than the project. Anything less is statically-verified.
 */
export function verificationLevel(check, { fresh = true } = {}) {
  if (!check || !fresh || check.complete === false) return 'statically-verified';
  if (check.relation === 'older') return 'statically-verified';
  return check.errors === 0 ? 'engine-verified' : 'statically-verified';
}

/**
 * @param parts  { tool, project, scan, check?, binary?, verification, timingMs, extra? }
 */
export function documentJson({ tool, project, scan, check = null, binary = null, verification = 'statically-verified', timingMs = null, extra = {} }) {
  const findings = scan.findings.map(findingJson);
  const engine = (check?.findings ?? []).filter((e) => !e.explainedBy?.length).map(engineFindingJson);
  const all = uniqueIds([...findings, ...engine]);
  return {
    tool: 'unslop-godot',
    version: tool,
    schema: SCHEMA_VERSION,
    project: project.root,
    target: targetJson(project),
    binary: binary ? { path: binary.path, version: binary.version, status: binary.channel === 'stable' ? 'stable' : binary.channel, relation: binary.relation ?? null } : null,
    verification,
    findings: all,
    counts: countsOf(all, { unreadable: unexplained(scan).length }),
    suppressed: [...(scan.suppressed ?? []).map((s) => ({ rule: s.id ?? null, file: res(s.file), line: s.line ?? null, reason: s.reason ?? 'suppressed in the code' })), ...(check?.suppressed ?? []).map((s) => ({ rule: null, file: res(s.file), line: s.line ?? null, reason: s.reason }))],
    timing_ms: timingMs ?? scan.stats?.ms ?? null,
    stats: scan.stats ? snakeKeys(scan.stats) : scan.stats,
    ...extra,
  };
}
