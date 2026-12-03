// From findings to patches. A plan says which fixes would be applied and why the others
// would not. It never writes anything.

import { toRes } from '../project/project.mjs';
import { applyEdits, groupRange, groupsConflict, validGroup } from './edits.mjs';

/** Paths a fix must never write: other people's code, the engine's caches, imports. */
export function forbiddenReason(rel) {
  if (/(^|\/)addons\//.test(rel)) return 'it is under addons/, which is somebody else\'s code';
  if (/(^|\/)\.godot\//.test(rel)) return 'it is under .godot/, which the engine regenerates';
  if (/\.(import|uid)$/.test(rel)) return 'the engine writes .import and .uid files';
  if (rel === 'project.godot' || rel.endsWith('/project.godot')) return 'project.godot needs a person to decide';
  if (rel.includes('#embedded')) return 'the script is embedded in a scene or resource';
  return null;
}

/**
 * What `fix` does with a finding, in one word. Every count of fixes (the sheet, `fix`, `report`, the JSON) goes by it.
 *   auto    `fix` makes the change, and it is safe to.
 *   review  `fix --tier review` makes the change, after a person has read it: it changes what the code does.
 *   manual  there is a way to fix it and no patch the tool may write: a person makes the change.
 *   null    the finding carries no fix at all.
 */
export function fixKind(finding) {
  const fix = finding.fix;
  if (!fix) return null;
  const patch = fix.edits?.length && (fix.tier === 'auto' || fix.tier === 'review') && !forbiddenReason(finding.file);
  if (patch) return fix.tier;
  return fix.note ? 'manual' : null;
}

/** Where an edit's text ends up in the patched file, given every edit that applies to it. */
function shifted(edit, all) {
  let shift = 0;
  for (const other of all) if (other.start < edit.start || (other.start === edit.start && other !== edit && other.end <= edit.start)) shift += other.text.length - (other.end - other.start);
  const start = edit.start + shift;
  return { start, end: start + edit.text.length };
}

/**
 * @param findings  what a scan returned
 * @param project   the open project (the scanned file contents live in it)
 * @param options   { tiers: ['auto'] }
 * @returns {{ files: Array, skipped: Array }}
 */
export function planFixes(findings, project, { tiers = ['auto'] } = {}) {
  const byFile = new Map();
  const skipped = [];
  for (const f of findings) {
    if (!f.fix?.edits?.length || !tiers.includes(f.fix.tier)) continue;
    const reason = forbiddenReason(f.file);
    if (reason) { skipped.push({ finding: f, reason }); continue; }
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file).push(f);
  }

  const files = [];
  for (const [rel, list] of byFile) {
    const script = project.fileAt(toRes(rel));
    if (!script) { for (const f of list) skipped.push({ finding: f, reason: 'the file is not a script or scene of this project' }); continue; }
    const candidates = [];
    for (const f of list) {
      if (f.fix.fileHash !== script.hash) { skipped.push({ finding: f, reason: 'the file changed after the scan; scan again' }); continue; }
      if (!validGroup(f.fix.edits, script.src.length)) { skipped.push({ finding: f, reason: 'the fix has overlapping or out-of-range edits' }); continue; }
      candidates.push({ finding: f, edits: f.fix.edits, range: groupRange(f.fix.edits) });
    }
    candidates.sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);
    const accepted = [];
    for (const c of candidates) {
      const clash = accepted.find((a) => groupsConflict(a.range, c.range));
      if (clash) { skipped.push({ finding: c.finding, reason: `it overlaps the fix for ${clash.finding.id} at line ${clash.finding.line}; run fix again afterwards` }); continue; }
      accepted.push(c);
    }
    if (!accepted.length) continue;
    const edits = accepted.flatMap((a) => a.edits);
    files.push({
      rel,
      abs: script.abs,
      hash: script.hash,
      before: script.src,
      after: applyEdits(script.src, edits),
      edits,
      applied: accepted.map((a) => a.finding),
      groups: accepted.map((a) => ({ finding: a.finding, newRanges: a.edits.map((e) => shifted(e, edits)) })),
    });
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return { files, skipped };
}
