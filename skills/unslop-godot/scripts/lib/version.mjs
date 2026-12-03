// Which Godot is this project for, which Godot binaries does the machine have, and how
// well do the two match? Everything else (the facts a rule uses, the engine a check runs
// on) hangs off these answers, so each one says where it came from.

import { compareVersions, parseVersion } from './facts.mjs';

/** What the project's own files say about the Godot it targets. */
export function describeProject(project) {
  const cfg = project.config;
  const notes = [];
  const files = project.allFiles;
  let lowerBound = null;
  const raise = (minor, why) => {
    if (!lowerBound || compareVersions(minor, lowerBound.minor) > 0) lowerBound = { minor, why };
  };
  if (files.some((f) => f.endsWith('.gd.uid') || f.endsWith('.gdshader.uid'))) raise('4.4', 'script `.uid` files exist, and the editor started writing them in 4.4');
  for (const scene of project.scenes.values()) {
    if (/\[node [^\]]*type="TileMapLayer"/.test(scene.src)) { raise('4.3', 'a scene uses TileMapLayer, which is new in 4.3'); break; }
  }

  const declared = cfg.version ?? null;
  const source = project.target.source;
  if (cfg.isGodot3) notes.push('This is a Godot 3 project (config_version 3 or 4). unslop-godot is built for Godot 4, so only the checks that hold in both are meaningful.');
  if (declared && lowerBound && compareVersions(lowerBound.minor, declared) > 0) {
    notes.push(`project.godot says ${declared}, but ${lowerBound.why}: the project has been opened in Godot ${lowerBound.minor} or newer.`);
  }
  const damage = cfg.refusal;
  if (!declared && !cfg.isGodot3) {
    if (damage) notes.push(`project.godot cannot be read (line ${damage.line}), so no Godot version is known. Checking against the newest facts.`);
    else {
      notes.push(lowerBound
        ? `project.godot names no Godot version. The files say ${lowerBound.minor} or newer (${lowerBound.why}). Checking against the newest facts.`
        : 'project.godot names no Godot version. Checking against the newest facts.');
    }
  }
  return {
    root: project.root,
    name: cfg.name ?? null,
    configVersion: cfg.configVersion,
    godot3: !!cfg.isGodot3,
    declared,
    features: cfg.features,
    target: project.facts.target.label,
    targetSource: source,
    inferredLowerBound: !declared && lowerBound ? lowerBound.minor : null,
    newerEditorSeen: !!(declared && lowerBound && compareVersions(lowerBound.minor, declared) > 0),
    renderer: cfg.renderer,
    csharp: cfg.usesCSharp,
    notes,
  };
}

/** The shape of a binary the oracle found, with what the version text says about it. */
export function describeBinary(b) {
  const parsed = parseVersion(b.version);
  return {
    path: b.path,
    full: b.full,
    version: b.version,
    minor: parsed ? minorOf(b.version) : null,
    channel: b.channel,
    preRelease: b.channel !== 'stable',
    mono: /\.mono\./.test(b.full ?? ''),
  };
}

/** One name for an engine binary wherever it is listed: `4.2.2`, `4.2.2 mono`, `4.8-rc1 (pre-release)`. The engine cache names its folders the same way. */
export function binaryName(b) {
  return `${b.version}${b.preRelease ? `-${b.channel}` : ''}${b.mono ? ' mono' : ''}${b.preRelease ? ' (pre-release)' : ''}`;
}

const channelRank = (c) => (c === 'stable' ? 0 : 1);

const minorOf = (version) => {
  const p = parseVersion(version);
  return p ? `${p.major}.${p.minor}` : null;
};

/**
 * The binary to ask the engine, and how it relates to the project: the same minor version when
 * there is one (stable before pre-release, the highest patch), else the nearest newer one, whose
 * parse and load results still mean something, else the newest older one.
 */
export function chooseBinary(binaries, targetMinor) {
  const list = binaries.map(describeBinary).filter((b) => b.minor && !b.version.startsWith('3.'));
  if (!list.length) return { binary: null, relation: 'none' };
  if (!targetMinor) {
    const newest = [...list].sort((a, b) => compareVersions(b.version, a.version) || channelRank(a.channel) - channelRank(b.channel))[0];
    return { binary: newest, relation: 'unknown' };
  }
  const same = list.filter((b) => b.minor === targetMinor).sort((a, b) => channelRank(a.channel) - channelRank(b.channel) || compareVersions(b.version, a.version));
  if (same.length) return { binary: same[0], relation: 'same' };
  const newer = list.filter((b) => compareVersions(b.minor, targetMinor) > 0).sort((a, b) => compareVersions(a.minor, b.minor) || channelRank(a.channel) - channelRank(b.channel) || compareVersions(b.version, a.version));
  if (newer.length) return { binary: newer[0], relation: 'newer' };
  const older = list.sort((a, b) => compareVersions(b.minor, a.minor) || channelRank(a.channel) - channelRank(b.channel) || compareVersions(b.version, a.version));
  return { binary: older[0], relation: 'older' };
}

/** The mismatch matrix of the spec, as a sentence the report can print. */
export function mismatchSentence({ relation, binary, target }) {
  const bin = binary ? `${binary.version}${binary.preRelease ? `-${binary.channel}, a pre-release` : ''}` : null;
  switch (relation) {
    case 'same': return `The Godot binary (${bin}) matches the project (${target}): engine results are authoritative.`;
    case 'newer': return `The Godot binary (${bin}) is newer than the project (${target}). Parse and type errors from the engine still count. Whether an API exists is judged from the ${target} facts, because the newer engine accepts things ${target} does not have.`;
    case 'older': return `The Godot binary (${bin}) is older than the project (${target}). It will reject valid newer code, so engine results are advisory and the API checks use the facts only.`;
    case 'none': return 'No Godot binary was found. The static checks still run; the engine check is skipped.';
    default: return binary ? `Found Godot ${bin}. The project names no version, so nothing to compare it with.` : 'No Godot binary was found.';
  }
}

/**
 * The whole answer for the `version` command and the report header.
 * `binaries` is what `findGodotBinaries` returned (or a stand-in in tests).
 */
export function resolveVersions({ project, binaries }) {
  const info = project ? describeProject(project) : null;
  // Without a version in project.godot there is nothing to match a binary against.
  const named = info && !info.godot3 && (info.declared || info.targetSource === 'flag');
  const all = binaries.map(describeBinary);
  const picked = info?.godot3 ? { binary: null, relation: 'godot3' } : chooseBinary(binaries, named ? minorOf(info.target) : null);
  return {
    project: info,
    binaries: all,
    chosen: picked.binary,
    relation: picked.relation,
    mismatch: info?.godot3
      ? 'A Godot 3 project: Godot 4 binaries are not used for it.'
      : mismatchSentence({ relation: picked.relation, binary: picked.binary, target: info?.target ?? null }),
    engineCheck: picked.binary && picked.relation !== 'older' && !info?.godot3 ? 'available' : picked.binary && picked.relation === 'older' ? 'advisory' : 'unavailable',
  };
}
