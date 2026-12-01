# Architecture and bloat

Read this when the AI wrote a lot of structure: managers, buses, base classes, state machines, pools. These are not bugs. Mention them, and simplify only when the user asks.

## What good Godot structure looks like

- A reusable thing is a scene made of child scenes (`Hurtbox`, `HealthComponent`) that talk by signals.
- Data in `Resource` files, logic in scripts, looks in scenes.
- Shallow inheritance, one or two levels. Variation comes from exported resources.
- Few autoloads, each with one job. A `static var` or a static function in a script with a `class_name` (`static var` from 4.1) covers many "managers" without an autoload.
- Folders by feature (`player/`, `enemies/goblin/`) with the scene and the script side by side. Lowercase `snake_case` file names.
- Style: `snake_case` for functions and variables, `PascalCase` for classes and nodes, `CONSTANT_CASE` for constants, signals in the past tense (`died`, `health_changed`). Order inside a script: signals, enums, constants, exports, variables, `@onready` variables, `_init`, `_ready`, other virtuals, public methods, private methods.

## State machines

| States | Use |
|---|---|
| two to five simple ones | `enum State { IDLE, RUN, JUMP }` and a `match` in `_physics_process` |
| many, with enter and exit code, shared by several actors | node-based or `RefCounted` state objects |
| driven by animation | the `AnimationTree` state machine |

A full framework (`State` base class, `StateMachine` node, one script per state) for three trivial states is bloat.

## Smells

- A base class that reads its children's members, or a script that reads `get_parent().some_variable`. A scene that assumes `../Player` exists cannot be reused. Use exported references.
- Logic in UI scripts: a health bar that computes damage.
- Defensive checks around calls that cannot fail: `if player != null and is_instance_valid(player) and player.has_method("take_damage")`. They hide a missing node, and nothing happens. Let required references fail loudly. Check only the optional ones.
- `has_method()` and `call("name")` between your own classes. Use typed references or `is`.
- A manager or singleton for everything (`GameManager`, `EnemyManager`, `UIManager`, `AudioManager`). Keep one to three autoloads.
- An event bus for a parent and its own child. A direct signal is enough.
- An abstract base class or "interface" with one implementation. (`@abstract` only exists from 4.5.)
- An object pool nobody measured (see `performance.md`).
- A copy of what the engine has: camera smoothing, a frame counter for timers, a loop that tweens by hand, overlap tests where an `Area2D` would do, sorting where `y_sort_enabled` would do.
- Comments that repeat the code, banner headers. Keep the comments that say why.
- A stub that looks finished: `pass # TODO`, a made-up return value, `print("Saving...")` instead of saving. Say so in the report: "this function is a stub".
- Leftovers: `print` spam, a test key like `if Input.is_key_pressed(KEY_F1): give_all_items()`. Remove them, or put them under `OS.is_debug_build()`.
- Logic copied across enemy scripts. A shared base script or component scene.
- `class_name` on every script, and numbers for layers, speeds and times scattered through the code. Put the numbers in `const` or `@export` (`@export_range`) at the top.
- Unused signals, variables and functions.
