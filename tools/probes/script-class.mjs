// V016. Unlike a single-file probe, a class_name needs an import to populate the class cache.
// Run: node tools/probes/script-class.mjs
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findGodotBinaries, makeEmptyProject, plain, runGodot } from '../../skills/unslop-godot/scripts/lib/engine/oracle.mjs';

const engines = findGodotBinaries({}).filter((e) => e.channel === 'stable' && /^4\.[78]\b/.test(e.version));
if (!engines.length) throw new Error('This probe needs a stable Godot 4.7 or 4.8 binary.');
for (const engine of engines) {
  const project = makeEmptyProject();
  try {
    writeFileSync(join(project.root, 'item.gd'), 'class_name InventoryItem\nextends RefCounted\n');
    writeFileSync(join(project.root, 'probe.gd'), `extends SceneTree
func _init() -> void:
	for entry in ProjectSettings.get_global_class_list():
		if entry["class"] == "InventoryItem":
			var item_script: Script = InventoryItem
			print("registered=", entry["class"], " ClassDB=", ClassDB.can_instantiate(&"InventoryItem"),
					" Script=", item_script.can_instantiate(), " native=", ClassDB.can_instantiate("Node"))
			quit()
			return
	quit(1)
`);
    for (const flags of [['--import'], ['--script', 'res://probe.gd']]) {
      const result = await runGodot(engine.path, ['--path', project.root, ...flags], { cwd: project.root });
      if (result.code !== 0 || result.timedOut || result.crashed || result.refused || result.out.includes('SCRIPT ERROR:')) throw new Error(plain(result.out));
      if (flags[0] === '--script') console.log(plain(result.out).trim());
    }
  } finally {
    project.cleanup();
  }
}
