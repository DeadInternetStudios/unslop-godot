// `fix`, the part that must not break a project that loaded before.
//
// The plan runs in memory first, in passes. Each pass scans, plans the fixes of the chosen
// tiers, applies them to an overlay, scans the patched files again, and puts a file back
// when its patch did harm:
//   - the same rule still fires on the text the patch wrote,
//   - a rule it fixed fires more often than before,
//   - the file parses worse (more syntax errors or statements kept only as tokens).
// A fix may uncover mistakes that were hidden before (a renamed base class makes its methods
// visible); that is not harm, and the result lists them in `uncovered` so the person is told.
// Only the final texts reach the disk, and only through the rails below. After the write the
// files are scanned once more from disk, and a file that got worse is restored byte for byte.
//
// Rails: never addons/, .godot/, *.import, *.uid, project.godot (see plan.mjs); a clean git
// tree or a backup of the exact current bytes unless --allow-dirty; each file must still be
// what was scanned; bytes outside the patches are untouched; a second run changes nothing.

import { chmodSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { scanProject } from '../engine/scan.mjs';
import { openProject, toRes } from '../project/project.mjs';
import { getRule } from '../rules/registry.mjs';
import { unexplained } from '../unreadable.mjs';
import { backupCovers, createBackup, rawHashes } from './backup.mjs';
import { gitState } from './git.mjs';
import { planFixes } from './plan.mjs';

function byFile(findings, rels) {
  const out = new Map(rels.map((r) => [r, []]));
  for (const f of findings) out.get(f.file)?.push(f);
  return out;
}

const count = (findings, id) => findings.filter((f) => f.id === id).length;

/**
 * The findings that are in `after` and were not in `before`: per rule and file, the ones past the
 * count there was before. Messages are not compared, because a fix can change the code a message quotes.
 */
export function uncovered(before, after) {
  const was = new Map();
  for (const f of before) was.set(`${f.id}|${f.file}`, (was.get(`${f.id}|${f.file}`) ?? 0) + 1);
  return after.filter((f) => {
    const key = `${f.id}|${f.file}`;
    const n = was.get(key) ?? 0;
    if (n > 0) { was.set(key, n - 1); return false; }
    return true;
  });
}

/** A pass may uncover more findings of a rule that cascades; only the end result has to be no worse. */
const judgedPerPass = (ids) => new Set([...ids].filter((id) => !getRule(id)?.cascades));
const overlaps = (range, r) => range[0] <= r.end && r.start <= range[1];

/**
 * Why a patched file is worse than the original, or null.
 * @param groups  the fixes applied to it, with where their text ended up (omit for a final check)
 */
function harm({ before, after, findingsBefore, findingsAfter, groups, fixedIds }) {
  if (after.health > before.health) return `the patched file has more syntax errors (${after.health} against ${before.health})`;
  for (const g of groups ?? []) {
    const still = findingsAfter.find((f) => f.id === g.finding.id && g.newRanges.some((r) => overlaps(f.range, r)));
    if (still) return `${g.finding.id} still fires at line ${still.line} after its fix`;
  }
  for (const id of fixedIds) {
    if (count(findingsAfter, id) > count(findingsBefore, id)) return `${id} fires more often after the fix than before`;
  }
  return null;
}

export function checkSafety(root, rels, { allowDirty, backupFirst, limitBackup }) {
  if (allowDirty) return { ok: true, via: 'allow-dirty' };
  const git = gitState(root);
  if (git.repo && !git.dirty) return { ok: true, via: 'clean git tree' };
  const stamp = backupCovers(root, rawHashes(root, rels));
  if (stamp) return { ok: true, via: 'backup', backup: stamp };
  if (backupFirst) {
    const made = createBackup(root, limitBackup ? { files: rels } : {});
    return { ok: true, via: 'backup', backup: made.stamp, created: true };
  }
  return { ok: false, reason: git.repo ? 'dirty' : 'no-git', dirtyFiles: git.files };
}

export function refusalMessage(safety) {
  if (safety.reason === 'dirty') {
    return 'The project has uncommitted changes, so git cannot undo a fix. Commit them, or run the same command again with --backup (it copies the files first). --allow-dirty writes with no way back.';
  }
  return 'This folder is not under git, so nothing can undo a fix. Run the same command again with --backup (it copies the files first). --allow-dirty writes with no way back.';
}

function writeAtomic(abs, text) {
  const mode = statSync(abs).mode;
  const tmp = `${abs}.unslop-tmp-${process.pid}`;
  writeFileSync(tmp, text);
  chmodSync(tmp, mode);
  renameSync(tmp, abs);
}

/** A file whose owner cannot write it: someone made it read-only, and a fix does not undo that. */
function isReadOnly(abs) {
  try {
    return (statSync(abs).mode & 0o200) === 0;
  } catch {
    return false;
  }
}

/** The bytes on disk are exactly this text, so writing text back changes nothing but the patches. */
function isRoundTrip(abs, text) {
  try {
    const raw = readFileSync(abs);
    return raw.toString('utf8') === text && Buffer.from(text, 'utf8').equals(raw);
  } catch {
    return false;
  }
}

/**
 * @param root     the project folder (holds project.godot)
 * @param options  { tiers, only, skip, godot, scope: Set of relative paths, dryRun, allowDirty,
 *                   backupFirst, maxPasses, beforeWrite, verifyHook }
 *                 `beforeWrite` and `verifyHook` exist so the tests can make the world misbehave.
 * @returns {{ refused, passes, applied, reverted, skipped, files, safety, findingsBefore, findingsAfter, unreadableAfter, uncovered }}
 *          `unreadableAfter` lists the scripts that the final scan still could not read in full and no finding explains.
 */
export function applyFixes(root, options = {}) {
  const report = runFixes(root, options);
  report.uncovered = uncovered(report.findingsBefore, report.findingsAfter);
  return report;
}

function runFixes(root, options) {
  const { tiers = ['auto'], only, skip, godot, scope = null, dryRun = false, allowDirty = false, backupFirst = false, maxPasses = 5 } = options;
  const open = (extra) => openProject(root, { godot, ...options.open, ...extra });
  const report = { dryRun, refused: null, passes: 0, applied: [], reverted: [], skipped: [], files: [], safety: null, findingsBefore: [], findingsAfter: [], unreadableAfter: [] };
  /** What is left is what the last scan found, and the scripts that scan could not read: "no errors" over a torn script is not a clean script. */
  const settle = (result) => {
    report.findingsAfter = result.findings;
    report.unreadableAfter = unexplained(result);
  };
  const overlay = new Map();
  const original = new Map();
  const locked = new Set();
  const seenSkips = new Set();
  const fixedIds = new Map(); // rel -> Set of rule ids a fix touched
  let settled = false;

  for (let pass = 1; pass <= maxPasses && !settled; pass++) {
    const project = open({ overlay });
    const scan = scanProject(project, { only, skip });
    if (pass === 1) report.findingsBefore = scan.findings;
    if (pass === 1) {
      for (const rel of new Set(scan.findings.filter((f) => f.fix?.edits?.length).map((f) => f.file))) {
        const script = project.fileAt(toRes(rel));
        if (script && !isRoundTrip(script.abs, script.src)) {
          locked.add(rel);
          report.skipped.push({ file: rel, line: null, id: null, reason: 'it is not plain UTF-8 text, so a fix could change bytes it should not touch' });
        } else if (script && isReadOnly(script.abs)) {
          locked.add(rel);
          report.skipped.push({ file: rel, line: null, id: null, reason: 'it is read-only, so it is left as it is. Make it writable to fix it' });
        }
      }
    }
    const candidates = scan.findings.filter((f) => !locked.has(f.file) && (!scope || scope.has(f.file)));
    const plan = planFixes(candidates, project, { tiers });
    for (const s of plan.skipped) {
      const key = `${s.finding.id}|${s.finding.file}|${s.reason}`;
      if (seenSkips.has(key)) continue;
      seenSkips.add(key);
      report.skipped.push({ file: s.finding.file, line: s.finding.line, id: s.finding.id, reason: s.reason });
    }
    if (!plan.files.length) { settle(scan); settled = true; break; }

    report.passes = pass;
    const rels = plan.files.map((f) => f.rel);
    const before = byFile(scanProject(project, { files: rels }).findings, rels);
    for (const f of plan.files) {
      if (!original.has(f.abs)) original.set(f.abs, f.before);
      overlay.set(f.abs, f.after);
    }
    const patched = open({ overlay });
    const after = byFile(scanProject(patched, { files: rels }).findings, rels);
    for (const f of plan.files) {
      const res = toRes(f.rel);
      const why = harm({
        before: project.fileAt(res),
        after: patched.fileAt(res),
        findingsBefore: before.get(f.rel),
        findingsAfter: after.get(f.rel),
        groups: f.groups,
        fixedIds: judgedPerPass(f.applied.map((a) => a.id)),
      });
      if (why) {
        overlay.set(f.abs, f.before);
        locked.add(f.rel);
        report.reverted.push({ file: f.rel, reason: why, ids: [...new Set(f.applied.map((a) => a.id))].sort() });
        continue;
      }
      const ids = fixedIds.get(f.rel) ?? new Set();
      for (const a of f.applied) {
        ids.add(a.id);
        report.applied.push({ pass, file: f.rel, id: a.id, line: a.line, message: a.message, note: a.fix.note, tier: a.fix.tier });
      }
      fixedIds.set(f.rel, ids);
    }
  }
  if (!settled) settle(scanProject(open({ overlay }), { only, skip }));

  // A rule that cascades is judged by where the passes ended up: a file that ends with more
  // findings of such a rule than it started with goes back to what it was.
  let putBack = false;
  for (const [rel, ids] of fixedIds) {
    const abs = [...original.keys()].find((a) => relative(root, a).split(sep).join('/') === rel);
    const inFile = (findings, id) => count(findings.filter((f) => f.file === rel), id);
    const worse = [...ids].find((id) => getRule(id)?.cascades && inFile(report.findingsAfter, id) > inFile(report.findingsBefore, id));
    if (!abs || !worse) continue;
    overlay.set(abs, original.get(abs));
    report.reverted.push({ file: rel, reason: `${worse} fires more often after the fix than before`, ids: [...ids].sort() });
    putBack = true;
  }

  // The check every written file gets at the end (below), made on the overlay: a preview must not
  // promise a file that the real run puts back. It compares each file with how it began, over all
  // the passes, which no single pass can see.
  const changed = [...overlay].filter(([abs, text]) => original.has(abs) && original.get(abs) !== text);
  if (changed.length) {
    const rels = changed.map(([abs]) => relative(root, abs).split(sep).join('/'));
    const startProject = open();
    const endProject = open({ overlay });
    const began = byFile(scanProject(startProject, { files: rels }).findings, rels);
    const ended = byFile(scanProject(endProject, { files: rels }).findings, rels);
    for (const [i, [abs]] of changed.entries()) {
      const res = toRes(rels[i]);
      const why = harm({ before: startProject.fileAt(res), after: endProject.fileAt(res), findingsBefore: began.get(rels[i]), findingsAfter: ended.get(rels[i]), groups: null, fixedIds: fixedIds.get(rels[i]) ?? new Set() });
      if (!why) continue;
      overlay.set(abs, original.get(abs));
      report.reverted.push({ file: rels[i], reason: why, ids: [...(fixedIds.get(rels[i]) ?? [])].sort() });
      putBack = true;
    }
  }
  if (putBack) settle(scanProject(open({ overlay }), { only, skip }));

  for (const [abs, text] of overlay) {
    const was = original.get(abs);
    if (was !== undefined && was !== text) report.files.push({ rel: relative(root, abs).split(sep).join('/'), abs, before: was, after: text });
  }
  report.files.sort((a, b) => a.rel.localeCompare(b.rel));
  report.applied = report.applied.filter((a) => report.files.some((f) => f.rel === a.file));
  if (dryRun || !report.files.length) return report;

  const rels = report.files.map((f) => f.rel);
  const safety = checkSafety(root, rels, { allowDirty, backupFirst, limitBackup: !!options.open?.loose });
  report.safety = safety;
  if (!safety.ok) {
    report.refused = { code: safety.reason, message: refusalMessage(safety), dirtyFiles: safety.dirtyFiles ?? [] };
    return report;
  }

  options.beforeWrite?.(report);
  for (const f of report.files) {
    if (!isRoundTrip(f.abs, f.before)) {
      report.refused = { code: 'changed', message: `${f.rel} changed since it was scanned, or is not plain UTF-8 text. Nothing was written. Scan again.`, dirtyFiles: [] };
      return report;
    }
  }

  const baseProject = open();
  const baseline = byFile(scanProject(baseProject, { files: rels }).findings, rels);
  const written = [];
  try {
    for (const f of report.files) { writeAtomic(f.abs, f.after); written.push(f); }
  } catch (err) {
    for (const f of written) writeAtomic(f.abs, f.before);
    report.refused = { code: 'write-failed', message: `Writing ${rels.join(', ')} failed (${err.code ?? err.message}). Every file was put back.`, dirtyFiles: [] };
    report.files = [];
    report.applied = [];
    return report;
  }

  const diskProject = open();
  const onDisk = byFile(scanProject(diskProject, { files: rels }).findings, rels);
  const forced = new Set(options.verifyHook?.({ files: rels }) ?? []);
  for (const f of [...report.files]) {
    const res = toRes(f.rel);
    const why = forced.has(f.rel)
      ? 'a check run after the write failed'
      : harm({ before: baseProject.fileAt(res), after: diskProject.fileAt(res), findingsBefore: baseline.get(f.rel), findingsAfter: onDisk.get(f.rel), groups: null, fixedIds: fixedIds.get(f.rel) ?? new Set() });
    if (!why) continue;
    writeAtomic(f.abs, f.before);
    report.reverted.push({ file: f.rel, reason: `${why}; the original was put back`, ids: [...(fixedIds.get(f.rel) ?? [])].sort() });
    report.files = report.files.filter((x) => x !== f);
    report.applied = report.applied.filter((a) => a.file !== f.rel);
  }
  settle(scanProject(open(), { only, skip }));
  return report;
}
