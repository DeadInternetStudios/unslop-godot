#!/usr/bin/env node
// Ask a real Godot binary what the class reference leaves out, and write it to
// skills/unslop-godot/facts/runtime.json.
//
//   hidden  properties and methods registered with the engine but not documented
//           (NavigationPolygon.vertices: stored, never in the reference)
//   compat  names the reference dropped in an older version that the engine
//           still accepts through compatibility code (AnimationPlayer.playback_process_mode,
//           BoxShape3D.extents)
//
// Both are real at runtime, so a rule that says "this does not exist" must not
// fire on them. The probe is two engine runs per engine, on an empty project.
//
// Safety. The probe makes one instance of each class it tests, so it only does that for a
// Node, a Resource or a RefCounted that is not an engine singleton (an abstract class is
// tested on a subclass): ProjectSettings is
// creatable on paper and crashes Godot 4.2.2 and 4.7.2 when a second one is made. Every run
// goes through runGodot (no window, no sound, a home of its own), the answer comes back in a
// file rather than through stdout, and the first run that fails ends the whole tool. It never
// retries a crashing batch, because each crash is a crash report and, outside runGodot, a
// native "Godot quit unexpectedly" dialog on the next launch.
//
// Each stable engine found is probed against the class reference of its own version and the
// answers are merged: a name the engine of any measured version still accepts is not "removed".
//
//   node tools/build-runtime.mjs [--godot /path/to/Godot]     one engine
//   node tools/build-runtime.mjs                              every stable engine found

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Facts } from '../skills/unslop-godot/scripts/lib/facts.mjs';
import { findGodotBinaries, makeEmptyProject, runGodot } from '../skills/unslop-godot/scripts/lib/engine/oracle.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FACTS_DIR = join(ROOT, 'skills', 'unslop-godot', 'facts');

const PROBE = `extends SceneTree
# static: list what the engine registers per class. compat: test candidate names on a live instance.
# Only a Node, a Resource or a RefCounted that is not a singleton is ever instantiated.

func _can_probe(cls: String) -> bool:
	if Engine.has_singleton(cls) or cls.begins_with("Editor") or cls.begins_with("OpenXR"):
		return false
	if not ClassDB.can_instantiate(cls):
		return false
	return ClassDB.is_parent_class(cls, "Node") or ClassDB.is_parent_class(cls, "Resource") or ClassDB.is_parent_class(cls, "RefCounted")

# An abstract class is tested on its first instance-able subclass: a member of the base is a member of the subclass.
func _target(cls: String) -> String:
	if _can_probe(cls):
		return cls
	for sub in ClassDB.get_inheriters_from_class(cls):
		if _can_probe(sub):
			return sub
	return ""

func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var manifest = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
	var out := {}
	var skipped: Array = []
	for cls in manifest["classes"]:
		if not ClassDB.class_exists(cls):
			continue
		var rec := {}
		if manifest["mode"] == "static":
			var props: Array = []
			for p in ClassDB.class_get_property_list(cls, true):
				if p.usage & (PROPERTY_USAGE_GROUP | PROPERTY_USAGE_SUBGROUP | PROPERTY_USAGE_CATEGORY):
					continue
				props.append(p.name)
			var methods: Array = []
			for m in ClassDB.class_get_method_list(cls, true):
				if not String(m.name).begins_with("_"):
					methods.append(m.name)
			var sigs: Array = []
			for s in ClassDB.class_get_signal_list(cls, true):
				sigs.append(s.name)
			rec["p"] = props
			rec["m"] = methods
			rec["s"] = sigs
		elif _target(cls) == "":
			skipped.append(cls)
		else:
			var target := _target(cls)
			printerr("@@UNSLOP_CLASS@@ ", target)
			var inst = ClassDB.instantiate(target)
			if inst != null:
				var ok: Array = []
				for n in manifest["candidates"].get(cls, []):
					if n in inst:
						ok.append(n)
				rec["compat"] = ok
				if inst is Node:
					inst.free()
		out[cls] = rec
	var f := FileAccess.open(args[1], FileAccess.WRITE)
	f.store_string(JSON.stringify({"classes": out, "skipped": skipped}))
	f.close()
	quit()
`;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    out[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : '';
  }
  return out;
}

const union = (a = [], b = []) => [...new Set([...a, ...b])].sort();

/** Names a class had in some version but not in the newest one, plus Godot 3 names whose Godot 4 name this class owns. */
function candidates(facts, renames, latest) {
  const out = new Map();
  const add = (cls, name) => {
    if (!out.has(cls)) out.set(cls, new Set());
    out.get(cls).add(name);
  };
  const runAt = (runs, idx) => runs?.some((r) => idx >= r[0] && idx <= r[1]);
  for (const [cls, rec] of Object.entries(facts.classes)) {
    if (!runAt(rec.r, latest)) continue;
    for (const bucket of ['m', 'p', 's']) {
      for (const [name, runs] of Object.entries(rec[bucket] ?? {})) if (!runAt(runs, latest)) add(cls, name);
    }
  }
  for (const table of ['function', 'property', 'signal']) {
    for (const row of renames.tables[table] ?? []) {
      for (const cls of facts.classesWithMember(row.to, latest)) add(cls, row.from);
    }
  }
  return out;
}

async function measure(godot, facts, renames) {
  const latest = facts.versions.findIndex((v) => v.id === godot.version);
  if (latest === -1) throw new Error(`the class reference has no ${godot.version}`);
  const wanted = candidates(facts, renames, latest);
  const manifest = Object.fromEntries([...wanted].map(([cls, names]) => [cls, [...names]]));
  const total = [...wanted.values()].reduce((a, s) => a + s.size, 0);
  console.error(`engine ${godot.full}; probing ${total} candidate names on ${wanted.size} classes`);

  const project = makeEmptyProject('probe');
  try {
    writeFileSync(join(project.root, 'probe.gd'), PROBE);
    const probe = async (payload) => {
      const input = join(project.root, 'manifest.json');
      const output = join(project.root, 'result.json');
      writeFileSync(input, JSON.stringify(payload));
      rmSync(output, { force: true });
      const res = await runGodot(godot.path, ['--path', project.root, '--script', join(project.root, 'probe.gd'), '--', input, output], { cwd: project.root, timeoutMs: 180_000 });
      if (res.crashed || res.timedOut || res.refused || !existsSync(output)) {
        const last = [...res.out.matchAll(/@@UNSLOP_CLASS@@ (\w+)/g)].pop()?.[1];
        const what = res.crashed ? 'crashed the engine' : res.timedOut ? 'timed out' : res.refused ? 'was refused' : 'wrote no result';
        throw new Error(`${godot.full}: the ${payload.mode} probe ${what}${last ? ` after it started ${last}` : ''}. Nothing more was started and runtime.json is unchanged. Keep that class out of the probe (see _can_probe in PROBE).`);
      }
      return JSON.parse(readFileSync(output, 'utf8'));
    };

    const stat = await probe({ mode: 'static', classes: Object.keys(facts.classes).filter((c) => facts.hasClass(c, latest)) });
    const live = stat.classes;
    const compatRun = await probe({ mode: 'compat', classes: [...wanted.keys()], candidates: manifest });
    for (const [cls, rec] of Object.entries(compatRun.classes)) live[cls] = { ...(live[cls] ?? {}), ...rec };
    const skipped = compatRun.skipped;
    if (skipped.length) console.error(`not instantiated, on purpose: ${skipped.join(', ')}`);

    const documented = (cls, bucket, name) => {
      const rec = facts.classes[cls];
      return rec?.[bucket]?.[name]?.some((r) => latest >= r[0] && latest <= r[1]);
    };
    const hidden = {};
    const compat = {};
    for (const [cls, rec] of Object.entries(live)) {
      if (!facts.classes[cls]) continue;
      const h = {};
      for (const key of ['p', 'm', 's']) {
        const list = (rec[key] ?? []).filter((n) => !n.startsWith('_') && !documented(cls, key, n) && !n.includes('/') && !facts.resolve(cls, n, { idx: latest }));
        if (list.length) h[key] = list.sort();
      }
      if (h.p || h.m || h.s) hidden[cls] = h;
      const c = (rec.compat ?? []).filter((n) => !n.startsWith('_') && !facts.resolve(cls, n, { idx: latest })).sort();
      if (c.length) compat[cls] = c;
    }
    return { hidden, compat, skipped };
  } finally {
    project.cleanup();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const facts = Facts.load({ overlay: false });
  const renames = JSON.parse(readFileSync(join(FACTS_DIR, 'renames_3to4.json'), 'utf8'));
  const found = findGodotBinaries({ explicit: args.godot, onSkip: (path, why) => console.error(`not used: ${path} (${why})`) });
  const engines = args.godot
    ? found.filter((b) => b.path === args.godot)
    : found.filter((b) => b.channel === 'stable' && facts.versions.some((v) => v.id === b.version));
  if (!engines.length) throw new Error('no stable Godot binary found; pass --godot /path/to/Godot');
  engines.sort((a, b) => a.version.localeCompare(b.version, 'en', { numeric: true }));
  if ('list' in args) {
    console.error(engines.map((e) => `${e.version} ${e.path}`).join('\n'));
    return;
  }

  const hidden = {};
  const compat = {};
  const skipped = new Set();
  const measured = [];
  for (const godot of engines) {
    const one = await measure(godot, facts, renames);
    for (const [cls, h] of Object.entries(one.hidden)) {
      hidden[cls] ??= {};
      for (const key of ['p', 'm', 's']) if (h[key]) hidden[cls][key] = union(hidden[cls][key], h[key]);
    }
    for (const [cls, list] of Object.entries(one.compat)) compat[cls] = union(compat[cls], list);
    for (const c of one.skipped) skipped.add(c);
    const count = (o) => Object.values(o).reduce((n, v) => n + (Array.isArray(v) ? v.length : (v.p?.length ?? 0) + (v.m?.length ?? 0) + (v.s?.length ?? 0)), 0);
    measured.push({ engine: godot.full, version: godot.version, hidden: count(one.hidden), compat: count(one.compat) });
  }
  const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  mkdirSync(FACTS_DIR, { recursive: true });
  const outFile = join(FACTS_DIR, 'runtime.json');
  const last = measured[measured.length - 1];
  writeFileSync(outFile, `${JSON.stringify({ schema: 2, engine: last.engine, version: last.version, measured, hidden: sortKeys(hidden), compat: sortKeys(compat), skipped: [...skipped].sort() }, null, 1)}\n`);
  console.error(measured.map((m) => `${m.version}: hidden ${m.hidden}, compat ${m.compat}`).join('\n'));
  console.error(`merged: ${Object.keys(hidden).length} classes with hidden members, ${Object.keys(compat).length} with compat names -> ${outFile}`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
