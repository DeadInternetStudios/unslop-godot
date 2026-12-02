# Fix report

Target: Godot 4.4, from `project/project.godot` (`unslop version`). The first
`unslop scan` found 9 findings (6 errors, 3 warnings). No scene file was changed;
`main.gd` and `save.gd` were not changed. All fixes below were checked with
`unslop lookup` for Godot 4.4 before applying them.

## What was wrong and what changed

### `project/player.gd`
- **T012** — `_ready(delta)` does not match the signature Godot calls, a parse
  error that stops the whole script (and so movement/jumping). Changed to
  `_ready()` (applied by `unslop fix`).
- **R003 + T004** — `@export @onready var sprite: Sprite2D = $Sprite2D` named a
  node that does not exist: the children in `player.tscn` are `Sprite` and
  `Shape`, so the lookup returned null and `_ready` then failed on it. Changed
  to `@onready var sprite: Sprite2D = $Sprite`, also dropping the redundant
  `@export` (the `@onready` value overwrote the inspector value anyway).
- **D002** — `velocity.x = direction * speed * delta` scaled velocity by
  `delta` a second time (`move_and_slide()` already applies the physics step),
  making sideways movement about 60× too slow. Changed to
  `velocity.x = direction * speed`.
- **V005** — `move_and_slide(velocity)` is the Godot 3 form; in Godot 4 it
  takes no arguments and reads the `velocity` property (`lookup
  CharacterBody2D.move_and_slide` confirms `func move_and_slide() -> bool`).
  Changed to `move_and_slide()`.

### `project/project.godot`
- **R002** — the input action `jump` used by `player.gd` was not defined, so
  Godot reported it as never pressed and jumping never happened. Added a
  `[input]` section defining `jump` on Space (`physical_keycode` 32 =
  `KEY_SPACE`, the key named in the task). This is the only change to
  `project.godot`. Arrow-key movement already used the built-in
  `ui_left`/`ui_right` actions and was left as-is.

### `project/hud.gd`
- **T001** — `var best := Save.data["best"]` used `:=` on a value from an
  untyped Dictionary (a Variant), which Godot cannot infer and rejects.
  Changed to `var best = Save.data["best"]` (applied by `unslop fix`).

### `project/ground.gd`
- **D001** — `position.x -= 4` moved the ground a fixed amount every frame, so
  scroll speed depended on frame rate. Changed to `position.x -= 240 * delta`,
  the same speed (4 px/frame at 60 FPS) at any frame rate.

### `project/obstacle.gd`
- **R001** — `$CollisionShape2D.disabled = true` was set inside
  `_on_body_entered`, while physics is flushing queries, so Godot rejected the
  change. Changed to `$CollisionShape2D.set_deferred("disabled", true)`
  (`lookup Node.set_deferred` confirms the API in 4.4).

## Verification

I did not run Godot, the editor, `check`, or `probe`, per the task rules, so
this is statically verified only — not engine-verified. After the fixes,
`unslop scan ./project` reports: "6 scripts · 4 scenes · no findings", and a
scan limited to the changed files also reports no findings.

## unslop-godot report (as generated after the fixes)

## unslop-godot report: Runner · target Godot 4.4

Nothing found that this tool looks for.

**How this was checked:** statically-verified. Scan (Godot facts 4.0 to 4.7.2, 60 rules).
