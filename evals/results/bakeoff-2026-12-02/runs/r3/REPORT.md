# Runner — what was wrong and what I changed

The project was fixed in place in `./project`. No files or scenes were added,
removed, or restructured; only the faulty lines below were changed.
No Godot program (game, editor, or headless) was run — the fixes were made by
static inspection of the scripts, scenes, and `project.godot`.

## `project/player.gd` — why the player did not move or jump

Four faults in this one script, several of them enough on their own to stop
the player and flood the output panel with errors:

1. **Broken sprite reference**
   `@export @onready var sprite: Sprite2D = $Sprite2D` combined `@export`
   with `@onready` and pointed at `$Sprite2D`, but the node in
   `player.tscn` is named `Sprite`. The lookup failed, leaving `sprite`
   null for the `sprite.modulate` assignment in `_ready()`.
   Changed to `@onready var sprite: Sprite2D = $Sprite`, matching the
   existing scene (the scene was not renamed).

2. **Wrong `_ready` signature**
   `func _ready(delta):` — the engine calls `_ready()` with no arguments,
   so this callback could not be invoked correctly.
   Changed to `func _ready():`.

3. **Horizontal speed multiplied by `delta` twice in effect**
   `velocity.x = direction * speed * delta` — `CharacterBody2D.velocity`
   is already in pixels per second and `move_and_slide()` applies `delta`
   itself, so this shrank the speed by another factor of ~60 and the
   player effectively stood still.
   Changed to `velocity.x = direction * speed`.

4. **Godot 3-style `move_and_slide(velocity)`**
   In Godot 4, `CharacterBody2D.move_and_slide()` takes no arguments; it
   uses the built-in `velocity` property. Passing an argument is an
   invalid call.
   Changed to `move_and_slide()`.

## `project/project.godot` — missing jump action

`player.gd` polls `Input.is_action_just_pressed("jump")`, but no `jump`
action was defined anywhere in the project, so every physics frame logged
an error about a nonexistent InputMap action and jumping could never fire.
(The arrow keys work via the built-in `ui_left`/`ui_right` actions, which
is why only jumping needed this.)

Added an `[input]` section defining `jump`, bound to the space bar
(`InputEventKey` with physical keycode 32, i.e. `KEY_SPACE`), as the task
description specifies.

## `project/ground.gd` — frame-rate-dependent scrolling

`_process(delta)` ignored its `delta` argument and moved the ground by a
fixed `position.x -= 4` on every rendered frame, so the scroll speed
depended entirely on the frame rate (and `delta` was reported unused).

Changed to `position.x -= 240.0 * delta` — the same 4 px/frame at 60 fps,
expressed in pixels per second — so scrolling is now frame-rate
independent. The wrap-around logic (`< -320` / `+= 320`) was correct and
is unchanged.

## `project/obstacle.gd` — changing physics state inside a physics callback

`_on_body_entered()` set `$CollisionShape2D.disabled = true` directly.
`body_entered` is emitted while the physics server is flushing queries,
and changing a collision shape's state at that moment is not allowed —
it produces "can't change this state while flushing queries" errors.

Changed to `$CollisionShape2D.set_deferred("disabled", true)`, which
applies the same change safely at the end of the frame, just before the
existing `hit` signal restarts the level via `main.gd`.

## Checked and left unchanged

These were inspected and found consistent, so per the instructions they
were not touched:

- `project/main.gd` — `$Spawn` / `$HUD` match `main.tscn`, the obstacle
  signal connection, score/best handling, and `reload_current_scene()` on
  hit are all correct.
- `project/hud.gd` — `$Label` matches `hud.tscn`; score/best formatting
  is correct.
- `project/save.gd` — the `Save` autoload in `project.godot`, the
  `user://runner.save` path, and the `store_var`/`get_var` pair are all
  consistent, so the best score persists correctly.
- All scenes (`main.tscn`, `player.tscn`, `obstacle.tscn`, `hud.tscn`) —
  node names, types, collision shapes, the floor, and the spawn timer are
  correct; every `$Node` reference in the scripts now resolves to a node
  that exists in its scene.
