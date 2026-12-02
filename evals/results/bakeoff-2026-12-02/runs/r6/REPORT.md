# Report

## Summary

The project is configured for Godot 4.2 (`project/project.godot` has
`config_version=5` and lists the `"4.2"` feature, and the scenes use
`format=3`), but much of the gameplay code and two scenes were still written
for Godot 3. Godot 4 removed or renamed those APIs, so the scripts failed to
parse/load — hence the red errors and the ship not moving. `score.gd` and
`end.gd` were already in Godot 4 style, which confirms this was a partial
Godot 3 → 4 mix-up rather than a design problem.

I made only the minimal Godot 3 → 4.2 corrections below, in place. The game's
code, scenes, node layout and logic are otherwise unchanged. No Godot program
(editor, game or headless) was run, as instructed; the fixes were verified by
reading every file and checking that no removed Godot 3 APIs remain and that
every `res://` path referred to exists.

## What was wrong and what I changed

### `project/player.gd`
- `extends KinematicBody2D` — that class was removed in Godot 4; changed to
  `extends CharacterBody2D`.
- `export var speed` → `@export var speed`, and `onready var sprite` →
  `@onready var sprite` (the bare `export`/`onready` keywords were removed
  in favour of annotations).
- Removed `var velocity = Vector2.ZERO`. `CharacterBody2D` already provides a
  native `velocity` property, so redeclaring it in the script is an error.
- `velocity = move_and_slide(dir.normalized() * speed)` — in Godot 4,
  `move_and_slide()` takes no argument and returns a `bool`; the velocity is
  read from the body's `velocity` property. Replaced with:
  `velocity = dir.normalized() * speed` followed by `move_and_slide()`.
  This was the direct reason the ship did nothing.

### `project/player.tscn`
- Root node type `KinematicBody2D` → `CharacterBody2D`, to match the script
  (the old type no longer exists).
- Node `Sprite` of type `Sprite` → type `Sprite2D` (`Sprite` was renamed).
  The node name is unchanged, so `$Sprite` in the script still works.

### `project/main.gd`
- `OS.get_ticks_msec()` → `Time.get_ticks_msec()` (moved to the `Time`
  singleton in Godot 4).
- `$Spawn.connect("timeout", self, "_on_spawn_timeout")` →
  `$Spawn.timeout.connect(_on_spawn_timeout)`, and
  `$Player.connect("collected", self, "_on_collected")` →
  `$Player.collected.connect(_on_collected)`. The old three-argument
  `connect()` form was removed, so no orb spawning or collecting ever got
  hooked up.
- `Orb.instance()` → `Orb.instantiate()` (`instance()` was renamed).
- `rand_range(20, 300)` / `rand_range(20, 160)` → `randf_range(...)`
  (`rand_range` was removed; `randf_range` is the float version, matching
  the `Vector2` position it feeds).
- `get_tree().change_scene("res://win.tscn")` →
  `get_tree().change_scene_to_file("res://end.tscn")`. Two faults in one
  line: `change_scene()` was removed in Godot 4, and there is no `win.tscn`
  in the project — the end screen is `end.tscn`. This is why reaching a
  score of 10 could never show the end screen.

### `project/orb.gd`
- `export var value` → `@export var value`.
- `yield(get_tree().create_timer(6.0), "timeout")` →
  `await get_tree().create_timer(6.0).timeout` (`yield` was removed in
  Godot 4 in favour of `await`). This was a parse error that broke the orb
  script entirely.

### `project/orb.tscn`
- Node `Sprite` of type `Sprite` → type `Sprite2D` (same rename as above;
  node name unchanged).

### `project/hud.gd`
- `onready var label` → `@onready var label`.
- `label.rect_position = Vector2(8, 8)` → `label.position = Vector2(8, 8)`
  (`rect_position` was removed from `Control` in Godot 4; `position` is its
  replacement).

## Files checked and left unchanged

These were already correct for Godot 4.2, so per the brief I did not touch
them:

- `project/project.godot` — Godot 4 config, `Score` autoload and
  `res://main.tscn` main scene are all valid.
- `project/score.gd` — already Godot 4 style (e.g. `changed.emit(total)`).
- `project/end.gd` — already Godot 4 style (`$Button.pressed.connect(...)`,
  `change_scene_to_file("res://main.tscn")`); its "Again" button already
  resets the score and returns to the main scene.
- `project/main.tscn`, `project/hud.tscn`, `project/end.tscn` — node types
  and properties are already Godot 4 format.

Other original code that is still valid in Godot 4.2 (for example
`emit_signal("collected", ...)` in `player.gd` and `randomize()` in
`main.gd`) was deliberately left as-is.

## Expected behaviour after the fix

Arrow keys move the ship (and turn its sprite), orbs spawn every 1.5 s and
bob/despawn as before, flying into an orb raises the HUD score, and at a
score of 10 the game switches to `end.tscn`, whose "Again" button resets
the score and restarts.
