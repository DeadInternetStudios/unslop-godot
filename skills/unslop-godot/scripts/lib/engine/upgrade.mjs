// A migration rehearsal has no session. Calling the normal scan/check commands
// twice would replace the user's baseline or record a check for the wrong target.
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import '../rules/index.mjs';
import { compareVersions, Facts } from '../facts.mjs';
import { openProject } from '../project/project.mjs';
import { engineFindingJson, findingJson, snakeKeys, targetJson, uniqueIds } from '../schema.mjs';
import { fingerprint } from '../state.mjs';
import { describeBinary } from '../version.mjs';
import { checkProject } from './check.mjs';
import { findGodotBinaries } from './oracle.mjs';
import { scanProject } from './scan.mjs';

// The same static message can quote a different version. The rule and source
// span identify it on unchanged inputs. Engine diagnostics can have no rule or
// column, so compare the actual wording, independently of any static matches.
function key(f) {
  const identity = f.source === 'engine' ? f.message : [f.rule, f.col, f.end_line, f.end_col];
  return JSON.stringify([f.path, f.line, f.severity, identity]);
}

export function difference(before, after) {
  const remaining = new Map();
  for (const f of before) {
    const k = key(f);
    remaining.set(k, (remaining.get(k) ?? 0) + 1);
  }
  const introduced = [], existing = [];
  for (const f of after) {
    const k = key(f);
    if (!remaining.get(k)) introduced.push(f);
    else {
      existing.push(f);
      remaining.set(k, remaining.get(k) - 1);
    }
  }
  const gone = before.filter((f) => {
    const k = key(f);
    if (!remaining.get(k)) return false;
    remaining.set(k, remaining.get(k) - 1);
    return true;
  });
  return { introduced, existing, no_longer_reported: gone };
}

// A minor like 4.7 uses the latest shipped patch. Never substitute the nearest
// version for a missing endpoint. Otherwise a 4.8 -> 4.9 comparison appears clean.
function endpoint(name, text) {
  if (!text) throw new Error(`upgrade needs --${name} (for example --from 4.7 --to 4.8).`);
  if (typeof text !== 'string' || !/^4\.\d+(?:\.\d+)?$/.test(text)) throw new Error(`--${name} needs a stable Godot 4 version, such as 4.7.2 or 4.8.`);
  const facts = Facts.load({ target: text });
  const selected = facts.versions[facts.index];
  if (!facts.target.known || (text !== selected.id && text !== selected.minor && text !== selected.id + '.0')) {
    throw new Error(`No facts for --${name} ${text}. The facts command lists the supported versions.`);
  }
  return facts;
}

// A session fingerprint covers parsed sources. Migration also depends on asset
// names, ignore markers and files like .uid and export_presets.cfg. Avoid
// reading large binary assets just to compare static inputs.
function inputs(project) {
  const hash = createHash('sha256').update(fingerprint(project));
  hash.update(JSON.stringify([project.userConfig, project.symlinks, project.allFiles.ignoredDirs]));
  for (const path of project.allFiles) {
    hash.update(path + '\0');
    if (/\.(?:cs|cfg|uid|import|gdextension)$/.test(path)) {
      const { size, mtimeMs } = statSync(path);
      hash.update(`${size}:${mtimeMs}\0`);
    }
  }
  return hash.digest('hex');
}

function analyse(project) {
  const scan = scanProject(project);
  if (scan.internalErrors.length) {
    const e = scan.internalErrors[0];
    throw new Error(`Cannot compare incomplete scans. ${e.rule} failed${e.file ? ' in ' + e.file : ''}: ${e.message}`);
  }
  return scan;
}

// Pin both binaries before loading anything. A newer engine can happily accept
// an old project's invalid API, defeating the purpose of the comparison.
export async function compareEngines(sides, { binaries = findGodotBinaries({ explicit: sides[0].project.userConfig?.godotPath }), check = checkProject } = {}) {
  const pair = sides.map(({ project }) => {
    const want = project.facts.versions[project.facts.index].id;
    const match = binaries.find((b) => b.channel === 'stable' && compareVersions(b.version, want) === 0);
    if (!match) throw new Error(`--engine needs Godot ${want} stable. Set UNSLOP_GODOT and GODOT_BIN to the two executables, or omit --engine for a static comparison.`);
    return describeBinary(match);
  });
  const results = [];
  const sameFiles = (a, b) => a.length === b.length && a.every((path, i) => path === b[i]);
  for (const [i, { project, scan }] of sides.entries()) {
    const binary = pair[i];
    const r = await check(project, { binary, relation: 'same', scan });
    if (!r.complete || !r.checked || r.checked !== r.requested.length) {
      throw new Error(`Godot ${binary.version} checked ${r.checked} of ${r.requested.length} files. No engine comparison. ${r.notes.join(' ')}`);
    }
    if (!sameFiles(r.requested, r.checkedFiles) || (i && !sameFiles(results[0].requested, r.requested))) {
      throw new Error(`Godot ${binary.version} checked a different list of files. No engine comparison.`);
    }
    results.push(r);
  }
  const run = ({ binary, checked, unloaded, suppressed }) => ({ ...binary, checked, unloaded, suppressed });
  return {
    from: run(results[0]), to: run(results[1]),
    ignored_dirs: results[0].ignoredDirs ?? [],
    ...difference(...results.map((r) => uniqueIds(r.findings.map(engineFindingJson)))),
  };
}

export async function compareProject(start, { from, to, engine = false } = {}) {
  if (!existsSync(start)) throw new Error(`${start} is not a file or folder.`);
  const dest = endpoint('to', to);
  const base = openProject(start, { godot: from });
  if (base.config.isGodot3) throw new Error('This is a Godot 3 project. The comparison needs two Godot 4 versions.');
  if (base.config.refusal) throw new Error('Fix project.godot first (P005). An unreadable project cannot supply a reliable comparison.');
  const source = endpoint('from', from ?? base.userConfig?.target ?? base.target.version);
  if (source.index >= dest.index) throw new Error('--to must select a newer release than the starting version. For a project already on 4.8, try --from 4.7 --to 4.8.');
  // A resolver memoizes native bases on the AST. Reusing an annotated project
  // would leak the old ClassDB into the new analysis.
  const initial = inputs(base);
  const before = analyse(base);
  const target = openProject(base.root, { godot: to, facts: dest });
  const after = analyse(target);
  if (initial !== inputs(target)) {
    throw new Error('The project changed between scans. Run the comparison again on unchanged files.');
  }
  const version = (p) => ({ ...targetJson(p), facts: p.facts.versions[p.facts.index].id });
  const engines = engine ? await compareEngines([{ project: base, scan: before }, { project: target, scan: after }]) : null;
  if (engine && inputs(openProject(base.root)) !== initial) {
    throw new Error('The project changed during the engine runs. Repeat the comparison on unchanged files.');
  }
  return {
    project: base.root, from: version(base), to: version(target),
    static: difference(...[before, after].map((s) => uniqueIds(s.findings.map(findingJson)))),
    engine: engines,
    stats: snakeKeys(after.stats),
  };
}
