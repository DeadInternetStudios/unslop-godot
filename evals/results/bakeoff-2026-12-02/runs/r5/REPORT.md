# Runner — fix report

Target: Godot 4.4 (from `project/project.godot`, `config/features` "4.4", `config_version=5`).
Checked with `unslop-godot` (`version`, `scan`, `lookup`, `explain`, `fix`, `report`) only.
No Godot program was run — no game, editor, headless run, `check` or `probe` — as `TASK.md` forbids it.
Verification is therefore **statically-verified only**: I do not claim the game was run.

## Before

First complete `scan`: 9 findings (6 errors, 3 warnings).

- `ground.gd`: D001 (warning)
- `hud.gd`: T001 (error)
- `obstacle.gd`: R001 (error)
- `player.gd`: T004 (warning), R003 (error), T012 (error), R002 (error), D002 (warning), V005 (error)

## What was wrong and what I changed

### `project/player.gd`

- T012 — `_ready(delta)`: Godot calls `_ready()` with no arguments, so the signature did not match the parent (parse error for the whole script, hence no movement at all).
  Changed (auto fix) to `func _ready():`.
- T004 + R003 — `@export @onready var sprite: Sprite2D = $Sprite2D`: `@onready` overwrites the `@export` value, and `player.tscn` has no child called `Sprite2D` — its children are `Sprite` and `Shape` — so `$Sprite2D` printed "Node not found" and returned null.
  Changed to `@onready var sprite: Sprite2D = $Sprite` (the real child in the unchanged scene).
- D002 — `velocity.x = direction * speed * delta`: `move_and_slide()` already applies the physics step, so the player moved about 60× too slowly.
  Changed to `velocity.x = direction * speed`.
- V005 — `move_and_slide(velocity)`: the Godot 3 form. Godot 4 reads the `velocity` property and takes no argument (`CharacterBody2D.move_and_slide() -> bool`, `CharacterBody2D.velocity: Vector2` — both confirmed with `lookup` for 4.4).
  Changed to `move_and_slide()`.
- R002 — `Input.is_action_just_pressed("jump")`: **not changed, see "Needs you" below.**

### `project/hud.gd`

- T001 — `var best := Save.data["best"]`: `:=` cannot infer a type from a value read out of the untyped Dictionary `Save.data`, so Godot errors.
  Changed (auto fix) to `var best = Save.data["best"]`.

### `project/ground.gd`

- D001 — `position.x -= 4` in `_process`: a fixed amount per frame, so the ground scrolled faster at higher frame rates.
  Changed to `position.x -= 240 * delta` (same 240 px/s at 60 FPS, frame-rate independent).

### `project/obstacle.gd`

- R001 — `$CollisionShape2D.disabled = true` inside `_on_body_entered`, which runs while physics is flushing queries; Godot rejects the change.
  Changed to `$CollisionShape2D.set_deferred("disabled", true)` (`Object.set_deferred` confirmed with `lookup` for 4.4).

### Not changed

- `project/main.gd`, `project/save.gd`, all scenes (`main.tscn`, `player.tscn`, `obstacle.tscn`, `hud.tscn`) and `project/project.godot`: no scanner finding required a change there, and the scenes were kept as they were.

## Needs you (1)

- `player.gd:17` R002 (manual tier — a decision, not a mechanical fix): the input action `jump` is not defined and the input map is empty, so Godot prints "The InputMap action ... doesn't exist" and jump is never pressed.
  Fix in Godot: Project > Project Settings > Input Map — type `jump` in "Add New Action", press Add, then use "+" to give it the Space key (the jump key described for this game).
  I did not add it to `project.godot` and did not substitute the built-in `ui_accept`: the skill forbids adding input actions to `project.godot` without asking, and `ui_*` actions are for menu focus, not gameplay. Arrow-key movement uses the built-in `ui_left`/`ui_right`, which the scanner accepts and which were already in the code.
  Until this action is added, jump will still not work and this one scanner error will remain; movement and the other fixes above are independent of it.

## After

Re-scans (`scan --files player.gd,ground.gd,obstacle.gd,hud.gd`, then a full `scan`):
6 scripts, 4 scenes, **1 finding (1 error)** — only the manual R002 above. All 8 other findings (2 auto, 6 review-tier) are gone.

`unslop report` output, as printed:

```
## unslop-godot report: Runner · target Godot 4.4

**Needs you (1)**
- player.gd:17: The input action `jump` is not defined. The input map is empty → Project > Project Settings > Input Map: type `jump` in "Add New Action", press Add, then use "+" to give it a key. [R002]

**How this was checked:** statically-verified. Scan (Godot facts 4.0 to 4.7.2, 60 rules).
```

Engine check: not run (forbidden by `TASK.md`, even though a matching 4.4.1 binary exists), so this is statically-verified, not engine-verified.
