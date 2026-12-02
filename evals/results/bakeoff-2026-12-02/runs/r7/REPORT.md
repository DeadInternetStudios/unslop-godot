# Fix report — Turret (Godot 4.2)

Target stayed at Godot 4.2 (`project.godot` untouched). No Godot program was run:
no game, no editor, no headless run, and no `check` or `probe`. Verification is
static only. All scenes (`.tscn`) were kept unchanged.

Before-scan (`unslop scan`, against Godot 4.2): 4 findings, all errors — three
`V010` (API newer than 4.2) and one `A001` (invented API). `unslop fix` (auto tier)
had no safe fixes to apply, so every fix below is a review/manual fix, checked with
`unslop lookup` / `unslop explain` before it was made.

## What was wrong and what changed

### `project/main.gd`

- `TileMapLayer` (line 5) was added in Godot 4.3 and does not exist in 4.2, and the
  `Ground` node in `main.tscn` is a `TileMap`. Changed the type to `TileMap`:
  `@onready var ground: TileMap = $Ground`.
- `kills.get_or_add("zombie", 0)` (line 22): `Dictionary.get_or_add` was added in
  Godot 4.3. Changed to the 4.2 equivalent, `kills.get("zombie", 0)`
  (`Dictionary.get` exists since 4.0).
- `enemy.connect("got_killed", _on_enemy_died)` (line 17): `enemy.gd` declares the
  signal `died`, not `got_killed`, so the connection failed when an enemy spawned
  and kills were never counted. Changed the signal name to `"died"`.

### `project/enemy.gd`

- `velocity += get_gravity() * delta` (line 15): `CharacterBody2D.get_gravity` was
  added in Godot 4.3. Replaced with the 4.2 equivalent, reading the project gravity
  setting:
  `var gravity: float = ProjectSettings.get_setting("physics/2d/default_gravity")`
  followed by `velocity.y += gravity * delta`.
- `$Shape.set_enabled(true)` (line 11): `CollisionShape2D` has no `set_enabled` in
  any Godot 4.x version. Changed to `$Shape.set_disabled(false)`, which enables the
  shape and exists in 4.2.

### `project/turret.gd`

- `targets = get_tree().get_nodes_in_group("enemies")` (line 13): `get_nodes_in_group`
  returns `Array[Node]`, which cannot be assigned directly to the declared
  `Array[Node2D]`. Changed to
  `targets.assign(get_tree().get_nodes_in_group("enemies"))`.
- `rotate_towards(nearest.global_position)` (line 20) is not a Godot API in any
  version. Changed to the real 4.2 API `look_at(nearest.global_position)`.
- `bullet.set_speed(320.0)` (line 30): `bullet.gd` has no `set_speed` method; it
  declares `speed`. Changed to `bullet.speed = 320.0`.
- `bullet.damage = 2` (old line 31) was removed: `bullet.gd` declares no `damage`
  property, so this assignment failed as soon as the turret first tried to fire.
  Nothing replaced it, because the bullet already deals damage with
  `body.hurt(1)` against the enemy's `hp = 3` — i.e. a zombie dies after three
  hits, as intended.

### Unchanged

`project/bullet.gd`, all four scenes (`main.tscn`, `turret.tscn`, `enemy.tscn`,
`bullet.tscn`) and `project.godot` needed no changes and were left as they were.
Every node path, group name (`enemies`), `res://` path and remaining signal named
in the scripts was checked against the scenes and scripts and exists.

## Verification

After the fixes, `unslop scan --files main.gd,turret.gd,enemy.gd,bullet.gd` and a
full `unslop scan` both report no findings (4 scripts, 4 scenes). This is
statically-verified only: the engine check was not run because this task forbids
running Godot and forbids `check`/`probe`.

## unslop report (verbatim)

## unslop-godot report: Turret · target Godot 4.2

Nothing found that this tool looks for.

**How this was checked:** statically-verified. Scan (Godot facts 4.0 to 4.7.2, 60 rules).
