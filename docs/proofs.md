# What was measured

Each section says what ran, what came out and what the result does not show. The commands are there so the numbers can be checked.

## 1. The official demos as a control

The demo projects in `godotengine/godot-demo-projects` come from people who know Godot, so a finding there needs a reason. Every error and warning the scanner reported on them got checked against the code and, where the engine could answer, against the engine. A finding is right when what it says is true of the code. It is wrong when the code is fine or the claim is not what happens.

```
node tools/fetch-corpus.mjs
node tools/scan-corpus.mjs ~/.cache/unslop-godot/corpus/demos-4.3 --list
```

The scan reads files and starts nothing. `fetch-corpus.mjs` keeps the text files (scripts, scenes, resources, shaders, `project.godot`) and leaves an empty file for every other path, so a `res://` path to a picture still resolves.

| Branch | Commit | Projects | Scripts | Errors | Warnings | Advisories | Internal errors |
|---|---|---|---|---|---|---|---|
| 4.2 | `4de36e7` | 108 | 305 | 22 | 5 | 24 | 0 |
| 4.3 | `52e3004` | 115 | 324 | 19 | 5 | 30 | 0 |
| master | `281a99f` | 140 | 435 | 10 | 5 | 57 | 0 |

Reading all 27, 24 and 15 errors and warnings found none wrong. The advisories were counted and not read one by one: a deprecation is advice by definition, and the facts say which names are deprecated.

### What the errors and warnings are

| Rule | Where | What is there | Branches | Verdict |
|---|---|---|---|---|
| A001, R003 | `2d/finite_state_machine/player/player_controller.gd` | `$States/Stagger` and `$Health` are not in `Player.tscn`, and no script declares `knockback_direction` | all | right |
| A001 | `2d/physics_tests/tests/functional/test_character*.gd` (3 files) | `extends TestCharacter`, and no script declares that class | 4.3 | right |
| T027 | `2d/physics_tests/test.gd`, `tests/functional/test_character.gd` | both say `class_name Test` | 4.3 | right |
| A001 | `3d/ik/fps/simple_bullet.gd` | `extends RigidDynamicBody3D`: 4.2.2 and 4.7.2 have no such class (`RigidBody3D`) | 4.2 | right |
| A001 | `mobile/android_iap/iap_demo.gd` | connects to `self._on_connect_error`, which the script does not define | 4.2 | right |
| A001 | `xr/openxr_origin_centric_movement/player.gd` | `get_gravity()` in a script that extends `XROrigin3D`: 4.7.2 and 4.8-rc1 have the method on `CharacterBody3D` only | master | right |
| D003 (4) | `audio/spectrum/show_spectrum.gd` | `lerp(a, b, ANIMATION_SPEED)` in `_process`, a fixed weight per frame | all | right, low stakes: it is a bar graph |
| D004 | `loading/serialization/player.gd` | `move_and_slide()` in `_process` | all | right |
| D004 | `misc/window_management/observer/observer.gd` | `transform.origin += ...` on a `CharacterBody3D` in `_process`, so it ignores walls | all | right as stated; the observer may be meant to fly through walls |
| F001 (2) | `2d/physics_tests/tests/functional/test_character_pixels.tscn` | parents are `SubViewportContainer/SubViewport/...`, the nodes are `ViewportContainer/Viewport/...` | 4.2, 4.3 | right |
| K001 | `2d/physics_platformer/enemy/enemy.gd` | `physics_material_override.friction = 1` changes a material every copy of the scene shares | all | right |
| R003 | `compute/heightmap/main.gd` (`misc/compute_shader_heightmap/` before master) | `HBoxContainer2` does not exist; the scene has `HBoxContainer` | all | right |
| R005 | `3d/material_testers/material_tester.tscn` | connects `toggled` to `_on_use_reflection_probes_toggled`, which `tester.gd` lacks | 4.3, master | right |
| R005 | `audio/text_to_speech/control.tscn` | connects `item_activated` to `_on_ItemList_item_activated`, which no script has | 4.2 | right |
| R005 (2) | `xr/openxr_hand_tracking_demo/pickup/pickup_handler.tscn` | connects `body_entered` and `body_exited` to functions the script lacks | 4.3, master | right |
| R016 (3) | `gui/pseudolocalization/Pseudolocalization.gd` | handlers take no arguments and `LineEdit.text_changed` passes one | 4.2 | right |
| V003 | `2d/role_playing_game/combat/turn_queue.gd`, `3d/ik/button_change_scene.gd`, `3d/ik/fps/example_player.gd` (2), `3d/physics_tests/tests/functional/test_collision_pairs.gd`, `networking/multiplayer_bomber/gamestate.gd` | `Array.remove`, `change_scene`, `deg2rad`, `find_node`, `set_network_peer` | 4.2 (the last also 4.3) | right |
| V004 | `3d/ik/fps/example_player.gd` | `PathFollow3D.unit_offset` | 4.2 | right |
| V013 | `KinematicCollision2D.collider`, `AcceptDialog.window_title`, `Engine.editor_hint` (2) | Godot 3 properties | 4.2 to master | right |

The V003, V004 and V013 rows, and the A001 rows for `RigidDynamicBody3D` and `get_gravity()`, were checked on the engine. `node tools/run-probe.mjs tools/probes/stale-names.gd --godot 4.2` prints what it does with each. 4.2.2, 4.7.2 and 4.8-rc1 gave the same answers except where a line says otherwise:

- `change_scene`, `find_node` and `set_network_peer` are not methods of their classes, and `Array.remove` fails where `remove_at` runs.
- `KinematicCollision2D.collider`, `AcceptDialog.window_title` and `PathFollow3D.unit_offset` are not properties. Reading or setting one stops the line with an "Invalid ... index" error. A property missing from a typed variable is only a parse warning, so the script loads and the line fails when it runs.
- Scripts that use `Engine.editor_hint` or `deg2rad()`, or that extend `RigidDynamicBody3D`, do not load. `get_gravity()` does not load in a script that extends `XROrigin3D`; it loads in one that extends `CharacterBody3D` on 4.7.2 and 4.8-rc1, and not on 4.2.2 (the facts say 4.3 added the method to `PhysicsBody3D`).

Most of these rows are stale lines in a branch that was not ported: the 4.2 branch still carries `deg2rad` and `find_node`.

### Three kinds of finding that were wrong, and are fixed

The first pass over these demos had errors that were not right. Each is now advice or gone, with a fixture that keeps it that way.

| Was | Why it was wrong | Now |
|---|---|---|
| V013 error: `StandardMaterial3D.flags_unshaded` is a Godot 3 property that Godot 4 does not have | The class has a `_set` that takes the old name, so the assignment works. Reading it fails | A write is advice (V012), a read is an error (V013), a name no `_set` takes is still an invented name (A001). The names come from the engine source (`tools/build-compat.mjs`). Fixtures: `V012/bad-kept-names.gd`, `V010/bad-kept-name-too-new.gd`, `V013/bad-set-only-read.gd` |
| A001 error: ten `Input.get_joy_*touchpad*` calls are not in the API (`misc/joypads/joypads.gd`, project says Godot 4.8) | The facts end at 4.7.2. 4.8-rc1 has the methods and 4.7.2 does not | A project that names a newer Godot than the facts gets advice that says so and says to run `check` with that engine. Fixtures: `A001/bad-newer-target.gd`, `A007/bad-newer-target.gd` |
| A001 error: `BillingClient` is not a class (`mobile/android_iap/store.gd`) | The project turns on `GodotGooglePlayBilling`, and the repository does not carry the plugin's folder. The fix text said to check the spelling | Advice that names the plugin and says to put it back. A plugin that is in the folder changes nothing. Fixtures: `A001/bad-plugin-missing`, `A001/bad-plugin-present`, `A001/good-plugin-present` |

### What this does not show

- The demos are clean code. They show that the rules stay quiet on code written by people who know Godot and that the findings on stale lines are true. They do not show how many errors the scanner misses; the engine comparison in section 4 of `docs/phase0.md` covers that for 132 projects.
- Nothing here is code written by a weak model. That is a separate measurement.
- A branch of the demos is one repository at one commit. Results on other repositories can differ.
