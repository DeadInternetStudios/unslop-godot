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
    const script = project.scripts.get(toRes(rel));
    if (!script) { for (const f of list) skipped.push({ finding: f, reason: 'the file is not a script in this project' }); continue; }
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
    });
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return { files, skipped };
}
