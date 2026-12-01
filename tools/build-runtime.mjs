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
// fire on them. The probe is one engine run on an empty project.
//
//   node tools/build-runtime.mjs [--godot /path/to/Godot]

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Facts } from '../skills/unslop-godot/scripts/lib/facts.mjs';
import { findGodotBinaries, makeEmptyProject, runGodot } from '../skills/unslop-godot/scripts/lib/engine/oracle.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FACTS_DIR = join(ROOT, 'skills', 'unslop-godot', 'facts');

const PROBE = `extends SceneTree
# static: list what the engine registers per class. compat: test candidate names on a live instance.
func _init() -> void:
	var manifest = JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
	var out := {}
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
		else:
			print("@@UNSLOP_CLASS@@ ", cls)
			if ClassDB.can_instantiate(cls):
				var inst = ClassDB.instantiate(cls)
				if inst != null:
					var ok: Array = []
					for n in manifest["candidates"].get(cls, []):
						if n in inst:
							ok.append(n)
					rec["compat"] = ok
					if inst is Node:
						inst.free()
		out[cls] = rec
	print("@@UNSLOP_JSON_BEGIN@@")
	print(JSON.stringify(out))
	print("@@UNSLOP_JSON_END@@")
	quit()
`;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[++i];
  return out;
}

/** Names a class had in some version but not in the newest one, plus Godot 3 names whose Godot 4 name this class owns. */
function candidates(facts, renames) {
  const latest = facts.versions.length - 1;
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const binaries = findGodotBinaries({ explicit: args.godot });
  if (!binaries.length) throw new Error('no Godot binary found; pass --godot /path/to/Godot');
  const godot = binaries[0];
  const facts = Facts.load({ overlay: false });
  const renames = JSON.parse(readFileSync(join(FACTS_DIR, 'renames_3to4.json'), 'utf8'));
  const wanted = candidates(facts, renames);
  const manifest = Object.fromEntries([...wanted].map(([cls, names]) => [cls, [...names]]));
  const total = [...wanted.values()].reduce((a, s) => a + s.size, 0);
  console.error(`engine ${godot.full}; probing ${total} candidate names on ${wanted.size} classes`);

  const project = makeEmptyProject('probe');
  try {
    writeFileSync(join(project.root, 'probe.gd'), PROBE);
    const probe = async (payload) => {
      const file = join(project.root, 'manifest.json');
      writeFileSync(file, JSON.stringify(payload));
      const res = await runGodot(godot.path, ['--path', project.root, '--script', join(project.root, 'probe.gd'), '--', file], { cwd: project.root, timeoutMs: 180_000 });
      const m = /@@UNSLOP_JSON_BEGIN@@\n([\s\S]*?)\n@@UNSLOP_JSON_END@@/.exec(res.out);
      return m ? JSON.parse(m[1]) : null;
    };
    const skipped = [];
    const probeCompat = async (classes) => {
      const result = await probe({ mode: 'compat', classes, candidates: manifest });
      if (result) return result;
      if (classes.length === 1) { skipped.push(classes[0]); return {}; }
      const mid = classes.length >> 1;
      return { ...(await probeCompat(classes.slice(0, mid))), ...(await probeCompat(classes.slice(mid))) };
    };

    const live = await probe({ mode: 'static', classes: Object.keys(facts.classes) });
    if (!live) throw new Error('the static probe printed no result');
    const compatLive = {};
    const names = [...wanted.keys()];
    for (let i = 0; i < names.length; i += 24) Object.assign(compatLive, await probeCompat(names.slice(i, i + 24)));
    for (const [cls, rec] of Object.entries(compatLive)) live[cls] = { ...(live[cls] ?? {}), ...rec };
    if (skipped.length) console.error(`could not instantiate safely: ${skipped.join(', ')}`);

    const latest = facts.versions.length - 1;
    const documented = (cls, bucket, name) => {
      const rec = facts.classes[cls];
      return rec?.[bucket]?.[name]?.some((r) => latest >= r[0] && latest <= r[1]);
    };
    const hidden = {};
    const compat = {};
    let hiddenCount = 0;
    let compatCount = 0;
    for (const [cls, rec] of Object.entries(live)) {
      if (!facts.classes[cls]) continue;
      const h = {};
      for (const key of ['p', 'm', 's']) {
        const list = (rec[key] ?? []).filter((n) => !n.startsWith('_') && !documented(cls, key, n) && !n.includes('/') && !facts.resolve(cls, n, { idx: latest }));
        if (list.length) h[key] = list.sort();
      }
      if (h.p || h.m || h.s) { hidden[cls] = h; hiddenCount += (h.p?.length ?? 0) + (h.m?.length ?? 0) + (h.s?.length ?? 0); }
      const c = (rec.compat ?? []).filter((n) => !n.startsWith('_') && !facts.resolve(cls, n, { idx: latest })).sort();
      if (c.length) { compat[cls] = c; compatCount += c.length; }
    }
    mkdirSync(FACTS_DIR, { recursive: true });
    const outFile = join(FACTS_DIR, 'runtime.json');
    writeFileSync(outFile, `${JSON.stringify({ schema: 1, engine: godot.full, version: godot.version, hidden, compat, skipped }, null, 1)}\n`);
    console.error(`hidden: ${hiddenCount} names on ${Object.keys(hidden).length} classes; compat: ${compatCount} names on ${Object.keys(compat).length} classes -> ${outFile}`);
  } finally {
    project.cleanup();
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
