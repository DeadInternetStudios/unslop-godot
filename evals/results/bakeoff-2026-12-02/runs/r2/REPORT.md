# Report — Orbs (Godot 4.2)

The project was written mostly in Godot 3 API while `project.godot` targets Godot 4.2
(`config_version=5`, `config/features "4.2"`), so several scripts failed to parse/load and the
ship never moved. No files, scenes, node layout, or gameplay logic were rewritten — only the
wrong names/calls/paths below were changed. `project.godot` was not touched and the Godot
version was not raised.

## What was wrong and what changed, by file

### `project/player.gd`
- `extends KinematicBody2D` (Godot 3 class, V001) → `extends CharacterBody2D`.
- `export var speed` / `onready var sprite` (Godot 3 syntax, V002) → `@export` / `@onready`.
- `var velocity = Vector2.ZERO` deleted (T009): `CharacterBody2D` already has a native
  `velocity` property in Godot 4 (`lookup CharacterBody2D.velocity` confirms it exists in 4.2),
  so redeclaring it is the "Member "velocity" redefined" error that stopped the script loading.
- `velocity = move_and_slide(dir.normalized() * speed)` (Godot 3 call, V005) →
  `velocity = dir.normalized() * speed` followed by `move_and_slide()` with no arguments, and a
  new `_ready()` sets `motion_mode = CharacterBody2D.MOTION_MODE_FLOATING` (the original call
  passed no up-vector, i.e. top-down movement; the constant was verified for 4.2 with `lookup`).

### `project/player.tscn`
- Root node type `KinematicBody2D` → `CharacterBody2D` (V008), to match the fixed script.
- Child node type `Sprite` → `Sprite2D` (V008).

### `project/main.gd`
- `OS.get_ticks_msec()` (V003) → `Time.get_ticks_msec()`.
- `$Spawn.connect("timeout", self, "_on_spawn_timeout")` and
  `$Player.connect("collected", self, "_on_collected")` (Godot 3 connect form, V005) →
  `$Spawn.timeout.connect(_on_spawn_timeout)` and `$Player.collected.connect(_on_collected)`.
- `Orb.instance()` (V003) → `Orb.instantiate()`; both `rand_range(...)` calls (V003) →
  `randf_range(...)`.
- `get_tree().change_scene("res://win.tscn")` was wrong twice: `change_scene` is the Godot 3
  name (V003) and `res://win.tscn` does not exist (R012, found by the re-scan after the auto
  fixes). The project's end screen is `end.tscn` ("All orbs collected" + "Again" button), so it
  is now `get_tree().change_scene_to_file("res://end.tscn")`.

### `project/orb.gd`
- `export var value` (V002) → `@export var value`.
- `yield(get_tree().create_timer(6.0), "timeout")` (Godot 3, V002) →
  `await get_tree().create_timer(6.0).timeout`.

### `project/orb.tscn`
- Node type `Sprite` → `Sprite2D` (V008).

### `project/hud.gd`
- `onready var label` (V002) → `@onready var label`.
- `label.rect_position = Vector2(8, 8)` (Godot 3 property, V004) → `label.position = …`
  (`Control.position` verified for 4.2 with `lookup`).

### Unchanged
`project/project.godot`, `project/score.gd`, `project/end.gd`, `project/main.tscn`,
`project/hud.tscn`, and `project/end.tscn` needed no changes: the `Score` autoload, the
`ui_left`/`ui_right`/`ui_up`/`ui_down` arrow-key actions, the scene signal connection in
`player.tscn`, and the "Again" button (reset score, return to `res://main.tscn`) were already
in Godot 4 form. Correct-looking-as-wrong code was left alone, e.g. `randomize()` (redundant
but harmless in Godot 4) and `emit_signal("collected", …)` (still valid).

## How it was checked

- `unslop version`: target Godot 4.2 from `project.godot`. A matching 4.2.2 binary exists, but
  per this task's rules no Godot program was run — no game, no editor, no headless run, and the
  skill's `check`/`probe` commands were not used. Engine check: not run (forbidden by the task),
  so the result below is statically-verified only, not a runtime test.
- Before (first complete scan): 18 findings — 15 errors, 3 advisories. 10 auto-tier fixes were
  applied with `unslop fix --backup`; the remaining 7 errors (which only fully appear once the
  Godot 3 names are gone, e.g. T009 and R012) and 3 advisories were fixed one at a time by hand
  as listed above, using `lookup` (Godot 4.2) before relying on any replacement name.
- After: `unslop scan --files player.gd,main.gd,orb.gd,hud.gd,player.tscn,orb.tscn` — no
  findings; full `unslop scan` over the whole project — 6 scripts, 5 scenes, no findings,
  exit code 0.

## unslop report (verbatim)

```
## unslop-godot report: Orbs · target Godot 4.2

Nothing found that this tool looks for.

**How this was checked:** statically-verified. Scan (Godot facts 4.0 to 4.7.2, 60 rules).
```

Gameplay flow traced by reading the final code: the `Spawn` timer instantiates orbs, the
player's pickup `Area2D` emits `collected`, `main.gd` adds it to the `Score` autoload and
updates the HUD, and at `Score.total >= 10` it changes to `end.tscn`, whose "Again" button
resets the score and returns to `main.tscn`.
