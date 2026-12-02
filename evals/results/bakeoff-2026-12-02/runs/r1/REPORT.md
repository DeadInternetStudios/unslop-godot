# Report

Fixed in place for Godot 4.2. No files or scenes were removed or replaced, and Godot was not run (per instructions); the fixes were checked by matching every script call against the nodes, signals and properties actually present in the project and against the Godot 4.2 API.

## `project/main.gd`

1. **Wrong node type for the ground** — `@onready var ground: TileMapLayer = $Ground` used `TileMapLayer`, which does not exist in Godot 4.2, and it did not match the scene either: the `Ground` node in `main.tscn` is a `TileMap`. This was a parse-time error as soon as the game started. Changed the type to `TileMap` (the scene was left as the author made it).
2. **Connected to a signal that does not exist** — the spawn code connected to `"got_killed"`, but `enemy.gd` defines and emits a signal called `died`, so the connection failed at runtime and kills were never counted. Changed to `enemy.connect("died", _on_enemy_died)`.
3. **Dictionary call not in Godot 4.2** — `kills.get_or_add("zombie", 0)` is not part of the 4.2 `Dictionary` API and errored when the counter ran. Changed to `kills.get("zombie", 0)`, which does the same job in 4.2 (returns `0` until the first kill is stored).

## `project/turret.gd`

1. **Typed-array assignment error** — `targets` is declared as `Array[Node2D]`, but `get_tree().get_nodes_in_group("enemies")` returns `Array[Node]`, and GDScript will not assign one to the other directly, so `_process` errored every frame. Changed the line to `targets.assign(get_tree().get_nodes_in_group("enemies"))`, which fills the same typed array (every enemy is a `Node2D`-derived `CharacterBody2D`) and keeps the author's declaration.
2. **Aiming method that does not exist** — `rotate_towards(nearest.global_position)` is not a `Node2D` method in Godot 4.2, so the turret script failed to load/run. Changed to `look_at(nearest.global_position)`, the 4.2 `Node2D` method that points the turret (and its `Muzzle`) at the nearest zombie.
3. **Bullet speed set through a missing method** — `bullet.set_speed(320.0)` called a function `bullet.gd` does not have; the bullet exposes a plain `speed` variable. Changed to the property assignment `bullet.speed = 320.0`.
4. **Bullet "damage" that does not exist (and was the wrong value)** — `bullet.damage = 2` set a property `bullet.gd` does not define, which errors when the first shot is fired. It also conflicted with the game's rule that a zombie dies after three hits: `bullet.gd` already calls `body.hurt(1)` per hit and `enemy.gd` gives a zombie `hp = 3`. Removed the bogus line, so each hit does 1 damage and a zombie takes exactly three hits.

## `project/enemy.gd`

1. **Collision-shape call that does not exist** — `$Shape.set_enabled(true)` is not a `CollisionShape2D` method in Godot 4.2, so every spawned zombie errored in `_ready`. The shape is controlled by its `disabled` property, so changed it to `$Shape.disabled = false` (same intent: shape enabled).
2. **Gravity call not in Godot 4.2** — `velocity += get_gravity() * delta` used `get_gravity()`, which a `CharacterBody2D` does not have in 4.2. Changed it to the 4.2 way of reading the project's default gravity: `velocity.y += ProjectSettings.get_setting("physics/2d/default_gravity") * delta`. The zombie still falls onto the floor and then walks left as before.

## Files checked and left unchanged

- `project/bullet.gd` — correct as written for 4.2: it connects `body_entered`, moves by `direction * speed`, and calls `hurt(1)` on bodies in the `enemies` group, which together with `hp = 3` in `enemy.gd` gives the intended three hits per kill. No change needed.
- `project/main.tscn`, `project/turret.tscn`, `project/enemy.tscn`, `project/bullet.tscn` — kept exactly as the author made them. Their node names, types and paths (`Ground`, `Spawn`, `Label`, `Muzzle`, `Shape`, the floor body) all match what the fixed scripts look up; the only mismatch was the `TileMapLayer` type in `main.gd`, fixed in the script rather than in the scene.
- `project/project.godot` — already a valid Godot 4.2 project (config version 5, main scene `res://main.tscn`, GL Compatibility); no change needed.

## Summary

Nine bad lines across three scripts (`main.gd`: 3, `turret.gd`: 4, `enemy.gd`: 2) — later-than-4.2 or non-existent APIs (`TileMapLayer`, `Dictionary.get_or_add`, `get_gravity`), wrong names (`got_killed`, `rotate_towards`, `set_enabled`, `set_speed`, `damage`), a typed-array mismatch, and one wrong damage value. Each was corrected to the Godot 4.2 equivalent with the smallest change that keeps the author's code, scenes and gameplay (turret aims at the nearest zombie, fires every 0.6 s, zombies walk in from the right along the floor and die after three 1-damage hits, and the label counts the kills). No Godot program was run to make or check these fixes.
