# Code that looks wrong and is right

Check this before you flag anything, and before you "fix" anything. Each item below is correct Godot 4 code. The scanner leaves it alone (tests keep it that way), and so must you.

## Time and movement

- `move_and_collide(velocity * delta)` is correct. It takes a motion vector for this step, not a velocity.
- `velocity += gravity * delta` and `velocity.x = move_toward(velocity.x, target, ACCEL * delta)` are correct. Acceleration is scaled by `delta`.
- `move_and_slide()` after `velocity = direction * speed` is correct. Do not add `delta`: `move_and_slide()` applies the step itself. (That is `D002`, the mistake in the other direction.)
- `lerp(a, b, speed * delta)` is an accepted way to smooth. Flag it only when the weight can exceed 1.
- `lerp(a, b, 0.1)` in `_physics_process` is steady, because physics ticks come at a fixed rate. In `_process` it is not (`D003`).
- `position.x += 2` in `_physics_process` is tied to the tick rate, not the frame rate. It is an advisory, not a bug.
- `_process` is the right place for UI, visual effects, animation that is not physics, and polling input. Do not move it to `_physics_process`.
- A change made once (in `_ready`, or on a key press) does not need `delta`.

## Names and syntax

- `connect("pressed", _on_pressed)` (a string name and a Callable) and `emit_signal("died")` are valid. `pressed.connect(_on_pressed)` and `died.emit()` are only the preferred style.
- `len()`, `range()`, `str()`, `print()`, `pass`, `elif`, `not`, `and` and `or` are GDScript. Do not take them for Python.
- `randomize()` is redundant in Godot 4 (the generator seeds itself) and harmless.
- `get_node("Child")`, `$Child` and `%UniqueName` on direct children or inside the same scene are fine.
- Code inside `if Engine.is_editor_hint():` and in `@tool` scripts uses editor APIs on purpose.
- A name the tool does not know may still exist: a `class_name` in another script, an autoload, a plugin in `addons/`. `unslop lookup <name>` and the project's own scripts decide, not memory.
- A class from a plugin that is not in the folder is not a typo. When `project.godot` turns on a plugin whose `addons/<name>/` is missing (a clone can lack its addons), `A001` says which plugin the class may come from. Put the plugin back; do not rename the class.

## Structure

- Autoloads for an event bus, settings, a save system or an audio manager are fine. Three or four are normal; a manager for every kind of thing is not.
- A script that extends `Node` and has no children is fine when it is a plain service.
- Deprecated is not broken. `TileMap` works in 4.3 and later: advise, do not "fix". The scanner calls it an advisory (`V012`), and no tier rewrites it.
- A scene with a signal connected in the editor has no `connect()` in code. That is not a missing connection.

## When the tool and your memory disagree

The tool reads the engine's own class reference for every version from 4.0 to 4.7.2. Your memory mixes versions. Run `unslop explain <ID>` for the rule and `unslop lookup <name>` for the name, and believe those.
