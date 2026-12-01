# Scene tree and node lifecycle

Read this when the code adds, removes, frees or reparents nodes, changes scenes, pauses, or uses `_init`, `_ready` and `@onready`.

## The order things happen

- `_init()` runs when the object is created, before the node is in the tree. No `get_node`, no `$Path`, no `get_tree()` there.
- `_enter_tree()` runs for a parent before its children.
- `_ready()` runs for the children first, then the parent. A parent can use its children in `_ready`. A child cannot count on its parent's `_ready` having run.
- `_ready()` runs once per node. A node that leaves the tree and comes back does not run it again unless `request_ready()` is called. Code that resets a pooled or re-added node belongs in a method such as `reset()`, called by whoever reuses it.
- `@onready` variables are assigned just before `_ready()`. In `_init` or in a setter that runs earlier they are `null`.
- Exported values are applied after `_init()` and before `_ready()`. In `_init` an `@export` still has its script default.

## Setters that touch children

A setter on an exported variable runs while the scene loads, when the children may not exist yet.

```gdscript
@export var title: String:
	set(value):
		title = value
		if is_node_ready():
			$Label.text = value
func _ready() -> void:
	$Label.text = title
```

`is_node_ready()` exists from 4.0.3. For older projects use `is_inside_tree()` as the guard and fill the label in `_ready()`.

## Removing and freeing

- `remove_child()` does not free the node. A node that was removed and never freed or added again leaks, with all its children. To clear a list, call `queue_free()` on each child. `reparent()` moves a node without leaking it.
- Use `queue_free()` for nodes. `free()` is immediate and crashes when a signal, a loop or a physics callback still uses the node. `free()` is for plain objects you made.
- A reference to a freed node is not `null`. Test stored references (a target, a list of enemies) with `is_instance_valid()`. `is_queued_for_deletion()` tells you the node leaves at the end of the frame.
- Never free an autoload.
- To find leaks, `print_orphan_nodes()` lists them. `Performance.OBJECT_ORPHAN_NODE_COUNT` counts them. `get_orphan_node_ids()` exists from 4.5.

## Spawning

Set the node's own values before `add_child`, and set `global_position` after it. A global position set on a node outside the tree uses no parent transform, so the value is wrong once the node is under a moved parent.

Use `PackedScene.instantiate()` to spawn. `duplicate()` copies the nodes but leaves resources shared with the original.

## Changing scenes

| Need | Call |
|---|---|
| a scene by path | `get_tree().change_scene_to_file(path)` and check the error it returns |
| a scene that is loaded already | `get_tree().change_scene_to_packed(packed)` |
| a node that is made already | `get_tree().change_scene_to_node(node)`, from 4.6 |

From a physics callback, use `call_deferred`.

## Pausing

`get_tree().paused = true` stops every node whose `process_mode` is `PROCESS_MODE_INHERIT` and that has no other mode above it. A pause menu built that way freezes itself. Set the menu to `PROCESS_MODE_WHEN_PAUSED` or `PROCESS_MODE_ALWAYS`. Timers from `create_timer()` keep running during a pause unless `process_always` is set to `false`.

## Names and paths

Node names are case sensitive: `$Player` is not `$player`. A name with a space needs quotes: `$"Health Bar"`. `%Name` finds a node that is marked "Access as Unique Name" in the same scene. Do not assume it reaches nodes inside an instanced child scene.

A scene built in code and saved with `PackedScene.pack()` keeps only the nodes whose `owner` is the root.
