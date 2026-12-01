# `@tool` and editor scripts

Read this when a script starts with `@tool`, extends `EditorPlugin` or `EditorScript`, or uses `Engine.is_editor_hint()`.

## Gameplay running in the editor

A `@tool` script runs inside the editor, and so do its `_ready`, `_process` and `_physics_process`. The AI adds `@tool` to see a preview, and then the enemy walks around in the editor or spawns nodes into the scene file. Guard the game code:

```gdscript
@tool
extends Node2D

func _process(delta: float) -> void:
	if Engine.is_editor_hint():
		_update_preview()
		return
	_gameplay(delta)
```

Write the script as a normal script first, add `@tool` last, and keep the editor code apart from the game code.

## Other mistakes

- **Freeing nodes.** `queue_free()` and `free()` in a tool script, above all on the owner of the scene, can crash the editor.
- **`@tool` missing on a script that extends a `@tool` script.** From 4.4 the engine warns about this (`MISSING_TOOL`). Add `@tool` to the child as well.
- **The inspector does not refresh.** After what `_get_property_list()` returns has changed, call `notify_property_list_changed()`. An `@export_tool_button` (4.4 and newer) needs a `Callable`.
- **An `EditorScript` has no undo.** Before the user runs one that changes files or the scene, tell them to save, or to commit.
- **Editor classes in game code.** `EditorInterface`, `EditorPlugin` and `EditorFileSystem` do not exist in an exported game. A runtime script that names them fails at export. Keep them in `@tool` scripts, in `addons/*/plugin` code, or inside `Engine.is_editor_hint()` blocks.

## For a fix

Do not remove `@tool` from a script just because the game logic runs in the editor. Add the guard, so the preview still works.
