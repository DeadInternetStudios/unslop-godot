# What was measured

Each section says what ran, what came out and what the result does not show. The commands are there so the numbers can be checked.

## 1. The official demos as a control

The demo projects in `godotengine/godot-demo-projects` come from people who know Godot, so a finding there needs a reason. Every error and warning the scanner reported on them got checked against the code and, where the engine could answer, against the engine. A finding is right when what it says is true of the code. It is wrong when the code is fine or the claim is not what happens.

```
node tools/fetch-corpus.mjs
node tools/scan-corpus.mjs ~/.cache/unslop-godot/corpus/demos-4.3 --list
```

The scan reads files and starts nothing. `fetch-corpus.mjs` keeps the text files: scripts, scenes, resources, shaders and `project.godot`. It leaves an empty file for every other path, so a `res://` path to a picture still resolves.

| Branch | Commit | Projects | Scripts | Errors | Warnings | Advisories | Internal errors |
|---|---|---|---|---|---|---|---|
| 4.2 | `4de36e7` | 108 | 305 | 22 | 5 | 24 | 0 |
| 4.3 | `52e3004` | 115 | 324 | 19 | 5 | 30 | 0 |
| master | `281a99f` | 140 | 435 | 10 | 5 | 57 | 0 |

Reading all 27, 24 and 15 errors and warnings found none wrong. I counted the advisories and did not read them one by one. A deprecation is advice by definition, and the facts list the names.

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
| D004 | `misc/window_management/observer/observer.gd` | `transform.origin += ...` on a `CharacterBody3D` in `_process`, so it ignores walls | all | right as stated. The observer may be meant to fly through walls |
| F001 (2) | `2d/physics_tests/tests/functional/test_character_pixels.tscn` | parents are `SubViewportContainer/SubViewport/...`, the nodes are `ViewportContainer/Viewport/...` | 4.2, 4.3 | right |
| K001 | `2d/physics_platformer/enemy/enemy.gd` | `physics_material_override.friction = 1` changes a material every copy of the scene shares | all | right |
| R003 | `compute/heightmap/main.gd` (`misc/compute_shader_heightmap/` before master) | `HBoxContainer2` does not exist, and the scene has `HBoxContainer` | all | right |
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
- Scripts that use `Engine.editor_hint` or `deg2rad()`, or that extend `RigidDynamicBody3D`, do not load. `get_gravity()` does not load in a script that extends `XROrigin3D`. In one that extends `CharacterBody3D` it loads on 4.7.2 and 4.8-rc1, and not on 4.2.2 (the facts say 4.3 added the method to `PhysicsBody3D`).

Most of these rows come from stale lines in a branch nobody ported. The 4.2 branch still carries `deg2rad` and `find_node`.

### Three kinds of finding that were wrong, and are fixed

The first pass over these demos had errors that were not right. Each is now advice or gone, with a fixture that keeps it that way.

| Was | Why it was wrong | Now |
|---|---|---|
| V013 error: `StandardMaterial3D.flags_unshaded` is a Godot 3 property that Godot 4 does not have | The class has a `_set` that takes the old name, so the assignment works. Reading it fails | A write is advice (V012), a read is an error (V013), a name no `_set` takes is still an invented name (A001). The names come from the engine source (`tools/build-compat.mjs`). Fixtures: `V012/bad-kept-names.gd`, `V010/bad-kept-name-too-new.gd`, `V013/bad-set-only-read.gd` |
| A001 error: ten `Input.get_joy_*touchpad*` calls are not in the API (`misc/joypads/joypads.gd`, project says Godot 4.8) | The facts end at 4.7.2. 4.8-rc1 has the methods and 4.7.2 does not | A project that names a newer Godot than the facts gets advice that says so and says to run `check` with that engine. Fixtures: `A001/bad-newer-target.gd`, `A007/bad-newer-target.gd` |
| A001 error: `BillingClient` is not a class (`mobile/android_iap/store.gd`) | The project turns on `GodotGooglePlayBilling`, and the repository does not carry the plugin's folder. The fix text said to check the spelling | Advice that names the plugin and says to put it back. A plugin that is in the folder changes nothing. Fixtures: `A001/bad-plugin-missing`, `A001/bad-plugin-present`, `A001/good-plugin-present` |

### What this does not show

- The demos are clean code. They show that the rules stay quiet on code written by people who know Godot and that the findings on stale lines are true. They do not show how many errors the scanner misses. The engine comparison in section 4 of `docs/phase0.md` covers that for 132 projects.
- Nothing here is code written by a weak model. That is a separate measurement.
- A branch of the demos is one repository at one commit. Results on other repositories can differ.

## 2. Real projects, read only

Fourteen projects from one developer's machine, none of them written for this test: games in progress, and one that is a translation of a large C# codebase. The method is the one in section 1: every error and warning was checked against the code. The scan reads files and starts nothing, and `UNSLOP_NO_STATE=1` keeps it from writing a `.unslop` folder into a project.

```
UNSLOP_NO_STATE=1 node tools/scan-corpus.mjs <project> ... --projects
```

| Projects | Scripts | Errors | Warnings | Advisories | Internal errors |
|---|---|---|---|---|---|
| 14 | 12,980 | 47 | 9 | 67 | 0 |

Ten projects had advisories only, mostly deprecated names, or nothing at all. Four had errors or warnings on the first pass, called A to D here. The names and paths stay out of this repository.

| | Scripts | Errors and warnings | Rules | Right | Wrong |
|---|---|---|---|---|---|
| A | 10,176 | 23 | A001 (14), L001 (9) | 23 | 0 |
| B | 263 | 24 | A001 (24) | 24 | 0 |
| C | 133 | 9 | A001 (6), R003 (2), R005 (1) | 9 | 0 |
| D | 88 | 1 | L001 (1) | 0 | 1, fixed |

Of 57 errors and warnings, 56 were right and one was wrong.

- A, the translation. A001 found a field that code reads and nothing declares, because the translator left out a backing field. It found `Array.contains`, where an Array has `has`. It found `day`, `month` and `year` read off the float that `Time.get_unix_time_from_system()` returns, and `m31` and `m32` on a `Transform2D`. L001 found nine places that take a child out of a container with nothing to free it. In the source language a garbage collector did that.
- B. Five scratch scripts in a tools folder read counters that the classes they use no longer declare. Each script stops at the first of those lines.
- C. A001: a script calls members on the autoload `game` that it does not have. R003: `get_node("body/rotate_head")` where the scene has no `body`. R005: a signal connected to a function that the script lacks.
- D. L001 on a function that removes every row of a list and adds them back. It keeps the rows in a dictionary and takes them from there, so nothing leaks. The fix the finding offered, `queue_free()` after `remove_child()`, would have freed the rows it needs. L001 now stays quiet when the same function adds nodes back that come out of state the script keeps. That means a member node, `_rows.get(id)`, `_rows[id]`, `pool.pop_back()` or a loop over a member collection. A row made new on every rebuild still counts, even when a dictionary holds it. Fixtures: `L001/good.gd`, `L001/bad-rebuild-fresh.gd`.

The review found one more thing. The message for A001 on an autoload that has no `class_name` said the member was not part of `undefined`. It now names the autoload, or the file for a preloaded script (`tests/script-receivers.test.mjs`).

### What this does not show

- Three projects gave 56 findings, and A gave 23 of them. Rules other than A001, L001, R003 and R005 reported no error or warning, so this says nothing about how they do on real code.
- I judged the findings against the code and did not run them in the engine. Section 4 of `docs/phase0.md` compares the scanner with the engine.
- It does not count what the scanner misses.

## 3. Speed

A CPU profile of a scan of project A showed one rule, A005, using 42% of the time. For every script it asked whether the project has a `.cs` file, by reading through the list of all files. The scan now asks once per project. `tests/scan-cost.test.mjs` counts how often a scan reads through the file list and fails when that number depends on how many scripts there are.

| Project A, 10,176 scripts | Before | After |
|---|---|---|
| `tools/scan-corpus.mjs`, CPU profiler on | 32.5 s | 6.7 s |
| `unslop scan`, wall clock, three runs | 94 s in an earlier run | 15.4, 19.2 and 17.4 s |

The machine is a 10-core M1 Max. Other jobs were running during all of these runs (load average 30 to 44), so a quiet machine is faster. All 14 projects, 12,980 scripts, take 58 s under the same load. The time depends on the size of the scripts as much as on their number. A project of 634 scripts took 10 s, and one of 10,176 smaller scripts took 7 s.

## 4. Does an agent do better with the skill?

Two evals ran. Each has a protocol that was committed before the first result ([`evals/PROTOCOL.md`](../evals/PROTOCOL.md)), and every helper run has a receipt signed by this machine in [`evals/results/`](../evals/results/).

```
node tools/bakeoff.mjs baseline
node tools/bakeoff.mjs stage <dir>
node tools/bakeoff.mjs score <dir>
node tools/routing.mjs stage <dir> --set holdout-2 --with <folder of skills>
```

**The bake-off.** One helper model fixed four broken projects with 43 planted defects, once with the skill and once without it, and the engine scored what it left. Three projects came out clean in each arm, so the skill is **not shown** to help. Each arm left one defect on `runner`. Without the skill it was a `:=` on a value read from a Dictionary. With the skill it was an input action that the skill told the agent not to add. The skill arm took about 4 times the tokens and 1.2 times the time. [`docs/evals/bakeoff-2026-12-02.md`](evals/bakeoff-2026-12-02.md) has the table, the costs and the limits.

**The routing eval.** A model read the name and description of the skill among other skills and a list of messages, and picked a skill for each. Among 301 skills, 20 of 20 fresh messages for this skill went to it, and no message for another skill did. [`docs/evals/routing-2026-12-02.md`](evals/routing-2026-12-02.md) has the six looks.

### Three faults this found in the skill

- **A description that missed symptoms.** The first description scored 100% among 9 skills and found 33 of 45 messages among 301. The 12 misses said what the game does and held no error and no code. The description and `SKILL.md` changed, and a new set of messages that I had not read scored 20 of 20.
- **A rule that forbade a safe fix.** The skill arm left a missing input action undone, because `SKILL.md` said not to edit `project.godot`. It now allows that one case, with lines that five engines read and a test that holds the key codes to the class reference.
- **Three rule faults found while writing the tasks.** D001 called a wrap a movement, V003 named the wrong class for a method on an `Area2D`, and the probe called a correctly scaled scroller a failure. Each has a test that fails without the fix.

### What this does not show

- One run for each cell, and one strong helper model. A weaker model may leave more, or may not follow the skill. Nothing here measures it.
- Neither arm could run the engine, so the bake-off covers the scan, the lookup and the fixer, and not the check and the probe.
- I wrote the tasks, the patterns and the skill. Two of the three changes above were made after I read results on the same material. The routing eval used a new set of messages to score the change. The bake-off did not: its ninth run uses the project where the failure was seen, so it checks the change and is not part of the result.
- The routing eval used one answering model and one machine's list of other skills.
