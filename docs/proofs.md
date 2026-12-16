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
| A001 | `xr/openxr_origin_centric_movement/player.gd` | `get_gravity()` in a script that extends `XROrigin3D`: 4.7.2 and 4.8 have the method on `CharacterBody3D` only | master | right |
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

The V003, V004 and V013 rows, and the A001 rows for `RigidDynamicBody3D` and `get_gravity()`, were checked on the engine. `node tools/run-probe.mjs tools/probes/stale-names.gd --godot 4.2` prints what it does with each. 4.2.2, 4.7.2 and 4.8 gave the same answers except where a line says otherwise:

- `change_scene`, `find_node` and `set_network_peer` are not methods of their classes, and `Array.remove` fails where `remove_at` runs.
- `KinematicCollision2D.collider`, `AcceptDialog.window_title` and `PathFollow3D.unit_offset` are not properties. Reading or setting one stops the line with an "Invalid ... index" error. A property missing from a typed variable is only a parse warning, so the script loads and the line fails when it runs.
- Scripts that use `Engine.editor_hint` or `deg2rad()`, or that extend `RigidDynamicBody3D`, do not load. `get_gravity()` does not load in a script that extends `XROrigin3D`. In one that extends `CharacterBody3D` it loads on 4.7.2 and 4.8, and not on 4.2.2 (the facts say 4.3 added the method to `PhysicsBody3D`).

Most of these rows come from stale lines in a branch nobody ported. The 4.2 branch still carries `deg2rad` and `find_node`.

### The shipping rules against the same projects

Six rules look for what a storefront rejects in a build rather than for a mistake in the code: `W006` (an editor class in a shipped script) and `X011` to `X015` (packed data, a close button that does nothing, saves outside `user://`, a link to another store, a debug-only branch). A rule written from a review checklist is the kind that fires on everything, so the same 363 projects were scanned with only those six:

```
node tools/scan-corpus.mjs ~/.cache/unslop-godot/corpus/demos-{4.2,4.3,master} --only W,X --list
```

| Branch | Projects | Scripts | Findings | Internal errors |
|---|---|---|---|---|
| 4.2 | 108 | 305 | 0 | 0 |
| 4.3 | 115 | 324 | 0 | 0 |
| master | 140 | 435 | 0 | 0 |

Nothing fired, and the reasons are the ones the rules encode rather than luck. Both branches carry the code that would trigger them:

| Trigger in the corpus | Files | Why no finding |
|---|---|---|
| `EditorInterface` | 13 (`2.5d/addons/node25d`, `plugins/addons/material_creator`, …) | every one is a `@tool` addon, and the rule exempts tool scripts, which the editor loads and the game never does |
| `OS.shell_open` | 40 calls | they open the docs, GitHub releases, a regex tester, an IP echo and `ProjectSettings.globalize_path("user://")`: no shop or payment host |
| `OS.is_debug_build` | 3 | none of them decides how the game plays, so there is no branch the release build skips |
| `auto_accept_quit`, `DirAccess.get_files_at("res://")` | 0 | nothing to catch |
| `NOTIFICATION_WM_CLOSE_REQUEST` | 1 | one project does handle the close request, so `X012` stays quiet on it |
| `export_presets.cfg` | 6 | all six leave `encrypt_pck` and `encrypt_directory` false and none sets `embed_pck` |

The `EditorInterface` row is the one that matters. A rule that looked for the name would report 13 false positives; the exemption is what makes it usable.

### Three kinds of finding that were wrong, and are fixed

The first pass over these demos had errors that were not right. Each is now advice or gone, with a fixture that keeps it that way.

| Was | Why it was wrong | Now |
|---|---|---|
| V013 error: `StandardMaterial3D.flags_unshaded` is a Godot 3 property that Godot 4 does not have | The class has a `_set` that takes the old name, so the assignment works. Reading it fails | A write is advice (V012), a read is an error (V013), a name no `_set` takes is still an invented name (A001). The names come from the engine source (`tools/build-compat.mjs`). Fixtures: `V012/bad-kept-names.gd`, `V010/bad-kept-name-too-new.gd`, `V013/bad-set-only-read.gd` |
| A001 error: ten `Input.get_joy_*touchpad*` calls are not in the API (`misc/joypads/joypads.gd`, project says Godot 4.8) | The facts then ended at 4.7.2. 4.8 had the methods and 4.7.2 did not. The facts now end at 4.8, so those calls are answered as real | A project that names a newer Godot than the facts gets advice that says so and says to run `check` with that engine. Fixtures: `A001/bad-newer-target.gd` and `A007/bad-newer-target.gd`, both at target 4.9 with `Input.query_touchpad_calibration` |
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

### What one finding costs to read

Time is not the whole cost: the scan is only useful if what it prints is small enough for an assistant to act on. Measured on `examples/slop-arena`, which has 64 findings:

| Form | Bytes | Roughly, tokens | Per finding |
| --- | ---: | ---: | ---: |
| `scan`, the default: evidence line, fix line, `why` | 38,583 | 9,600 | 603 bytes |
| `scan --short`, one line each | 10,643 | 2,700 | 166 bytes |
| `scan --json`, for a program | 87,854 | 22,000 | 1,373 bytes |

The default output is what makes the tool usable by a person: it prints the line the finding is on, what to write instead, and one sentence about why it matters. That is 2.3 times what the one-line form costs and a quarter of the JSON. An assistant that only needs the list asks for `--short`; one that has to write a fix reads the default.

For scale, the whole corpus scans in about 370 ms per 100 scripts, 11.5 ms per project at the median, so the time is not what limits an agent. The output volume is.

### What this does not show

- The token figures are bytes divided by four. That is close for English prose and code and is not what a particular model charges.
- The corpus time was measured with the machine under load (load average in the 30s, see the section above), so the milliseconds are an upper bound.
- The three forms are not interchangeable: `--short` drops the evidence and the fix, and the JSON is the only one that carries the patch edits.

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

## 5. Does the fixer keep its promises?

`fix` rewrites scripts for people who often cannot read the diff, so six things must stay true.

1. It writes nothing it must not: `addons/`, `.godot/`, `.import`, `.uid`, `project.godot` and files that are not plain text.
2. It changes no byte outside a fix.
3. It puts a file back when the check after the write fails.
4. A second run changes nothing.
5. It leaves no `override.cfg` and no temporary file, even when something stops the tool.
6. The scan stays quiet on correct code.

[`verify/ledger.tsv`](../verify/ledger.tsv) states them as 23 properties. Each has a check. I showed each check failing on a defect I planted in the code, and the failing runs are in `verify/red/`.

```
node verify/plan.check.mjs      # the planner
node verify/run.check.mjs       # one run of fix
node verify/again.check.mjs     # a second run
node verify/engine.check.mjs    # engine runs, with a stand-in for the engine
node verify/discovery.check.mjs # the search for a Godot binary, with stand-ins
100x verify run                 # all 23 rows, and whether each still holds
```

The five programs need only Node. Each calls the tool's own functions on a small model and prints the steps that break a property. `npm test` runs them (`tests/verify.test.mjs`). All 23 rows hold.

The ledger has 60 more rows, marked `waived`. They name code that no property covers: the parsers, the command line, the MCP server, the hooks, the decoder, the tools, the demo project and the evals. Each row says why and which tests pin the code. A waiver is a record that I left that code out of the properties. It proves nothing about the code.

| Properties | Rows | Check | Level |
|---|---|---|---|
| The planner never plans a fix for a path it must not touch, for a file that changed, or with edits that land on each other, and it always answers | 6 | every set of up to 3 fixes from a menu of 51: 17,466 states | exhaustive |
| A run writes nothing it must not and nothing outside a fix, puts back what fails, keeps its backup, changes nothing the second time and leaves nothing behind | 8 | 31 cases of a run, on one project of 24 files and one folder of loose files | sampled |
| A second run changes nothing, and no run leaves a file worse | 2 | 81 projects: every fixture that has a fix, and the demo | sampled |
| An engine run ends, keeps to a home of its own, runs on a copy, and dies with the tool | 4 | 20 stand-in engines, and `tests/engine-safety.test.mjs`, which stops the tool with three signals | sampled |
| Uncommitted changes stop a run | 1 | `tests/fix.test.mjs`, on real git repositories | sampled |
| A Godot path a person names is used only when it answers `--version` with a version, and one that cannot be used is reported once, with the reason, and never picked | 1 | 12 named paths with stand-in engines: good ones, a missing path, one that prints no version, one that fails, one that cannot run, one named twice | exhaustive |
| The scan is silent on correct code | 1 | `tests/rules.test.mjs`, on the control corpus | sampled |

"Exhaustive" means the program visited every reachable state of its model. For the others I chose the cases, so the ledger says sampled whatever the program prints.

The walk through the demo (`tests/demo.test.mjs`: scan, fix, hand edits, second run, report) guards the main flow. It passes 14 of 16 tests, and the other 2 need an engine. With an engine, all 16 pass on each of five engines. So do all 88 engine tests ([`docs/phase0.md`](phase0.md) section 6b), run on commit `e90bb22`. With a `fix` that stops after one pass, 5 of the 14 fail.

### How hard each check is to fool

A passing check says little until a broken program fails it. `100x verify mutate` plants one defect at a time, from a fixed list, in the code a row covers, and runs the check. A defect counts as caught when any check that covers the code failed on it. A defect that only made a check run out of time counts as caught too, and is named.

| Code | Planted | Caught | Score | Seen by |
|---|---|---|---|---|
| `plan.mjs`, `edits.mjs` | 114 | 108 | 94.7% | the planner model |
| `apply.mjs` | 186 | 177 | 95.2% | the run model, the second-run check, the git tests |
| `backup.mjs` | 105 | 81 | 77.1% | the run model |
| `git.mjs`, lines 15 to 38 | 101 | 75 | 74.3% | the git tests, the run model |
| `oracle.mjs`, five stretches: the safe flags, the reaper, `runGodot` and the copy | 289 | 239 | 82.7% | the engine model, the kill tests |
| The scan: 100 of 29,480 possible defects, drawn with seed 1 | 100 | 40 | 40% | the control corpus |
| `oracle.mjs`, lines 55 to 115: the search for a binary, 80 of 148 possible defects, drawn with seed 1 | 80 | 34 | 42.5% | the discovery model |

One defect in `apply.mjs` and 11 in `oracle.mjs` were caught only because the check ran out of time. Without them `apply.mjs` scores 94.6% and `oracle.mjs` 78.9%. The machine was busy (load average 20 to 130), so a quiet one would show fewer timeouts. The reports are in `verify/mutation/`.

The last row was measured on 3 December, the day after the rest, when the search learned to name a path that is not a file and this row was added for it. Caught by nothing when first measured under the engine row's check (0 of 80: that check never looks for a binary), it is caught 34 times by its own. Its 46 survivors sit in the search itself (lines 82 to 87), in the search's default, or in the prefix of the temporary home a `--version` run gets: the discovery cases never run the search, because what it finds is this machine's data, not a promise. The tests of `version` and `doctor` ask for it on the machine at hand. One of the 34 was caught only because the check ran out of time; without it the row scores 41.3%.

The other scores were measured on 2 December, and the code of four rows changed after that. I did not plant defects again. `plan.mjs` gained 29 lines and lost 1: `fixKind`, and `lineEnding` and `inLineEnding`, which give a line that a fix adds the line ending of its file. The two planner files now allow 136 defects, and 114 were planted. `apply.mjs` changed in rounds 4 and 5, `backup.mjs` in round 3, and the scan's rules and `scan.mjs` in rounds 1, 2, 4 and 5. Each change was read and recorded as a sync in `verify/history.tsv`, and the check of every row still passes (`100x verify status`). The planner model works on the script `abc`, which has no line ending, so it cannot see a defect that matters only in a file with Windows line endings. `tests/fix.test.mjs` holds that case. `edits.mjs`, `git.mjs` and `oracle.mjs` are as they were when measured.

To measure again on Node 26, delete the two tracked links `.agents/skills/unslop-godot` and `.claude/skills/unslop-godot` for the run, and put them back with `git checkout -- .agents/skills/unslop-godot .claude/skills/unslop-godot`. While they are there, `100x verify mutate` stops at once with "Recursive option not enabled, cannot copy a directory".

I read every one of the 115 survivors in the first five rows.

| What the survivor was | Count | Example |
|---|---|---|
| A change nobody can see | 98 | a word of the `git status` command line that git ignores, a folder name inside a backup, which the code writes and reads the same way, the Windows branch on a Mac, a second scan that returns the same findings |
| Code no input reaches | 6 | an empty list of edits, which the planner drops before it asks |
| A choice the code does not promise | 3 | which of two fixes that start at the same place goes first, and whether a finding that only touches the new text is still there |
| A gap, left open | 8 | listed under "What this does not show" |

The scan sample left 60 survivors. 42 changed a word in a table or a message, and 18 changed a condition. Of those 18, 4 sit in the text of a fix or a message, and 6 change nothing a person can see. The other 8 sit in a guard that no fixture reaches, such as `async def` or a call to a function named `add_action`. So the corpus holds what someone wrote down, and 40% is how far it holds the scan.

### What it found

- **A stopped check left a copy of the project behind.** The kill test stopped `check` with SIGTERM, and the copy of the project, with its `override.cfg`, stayed in the temp folder. So did the engine's home folder. 222 folders left by earlier runs were in the temp folder of this machine. The tool now removes its folders when it exits and when something stops it (`7714021`).
- **The tests for that fix passed without it.** The first mutation run on the reaper left 12 of 39 defects alive. The stand-in engine ended on the polite signals, so a reaper that sent only those passed. The stand-in now ignores them, as an engine busy in native code does. I added two tests: a stop by an exit, and one reaper however many runs came before. 7 survive now, 6 of them in the Windows branch.
- **Three things the git rail did not test.** A first sample on `git.mjs` caught 20 of 60. No test covered a new script that git does not know, a renamed script, a deleted script, or a project inside a bigger repository. Each has a test now, and the whole stretch scores 74.3%.
- **Three cases the run model never played.** Three planted defects survived. They were a file deleted between the scan and the write, a finding wider than its fix that still fires, and a restore with no backup. The model now plays each of them. On its own it catches 3 more defects in `apply.mjs` (160 of 186) and 3 more in `backup.mjs` (81 of 105).
- **The engine check failed on a busy machine, and its first scores counted that as a catch.** A reviewing model ran `verify/engine.check.mjs` and it failed on the first run. Twelve runs at once failed twice. The stand-in that ignores the polite stop has 300 ms to write its marks before the runner stops it. A shell can need longer at a load average of 100. The check read the missing marks as an engine that kept its folders outside its home. Now the stand-in writes a `ready` mark first. The check plays a stand-in again, with twice the timeout and up to four plays, when the runner stopped it before that mark. 60 runs at once pass. I measured the three engine rows again. `oracle.mjs` lost 2 catches, 241 to 239 of 289. Two words in the Windows branch, which no run on a Mac reaches, had failed the old check by chance.
- **Dead code.** `listFiles` had a parameter that nothing set, `validGroup` had a line that could not run, and `checkSafety` had defaults for options its only caller always passes. All three are gone.
- **Rows that covered the wrong code.** The three engine rows covered `override.mjs`, which builds the text of an `override.cfg`. Planted defects there were caught 9 times in 130. The rows say where files go and how a run ends, and `tests/check.test.mjs` holds what the override says, so they no longer cover it. The eight run rows did not cover `git.mjs`, which decides whether a folder is under git. They do now.

### What this does not show

- I chose the cases of every row but the planner. A defect that needs a case nobody wrote passes. The planner is exhaustive for its model only: at most 3 fixes from a menu of 51, on a script of 3 characters.
- The engine rows play stand-ins and never start Godot. `tools/engine-agree.mjs` and `tools/mutate-agree.mjs` run the real engine, and `docs/phase0.md` holds what they printed. Nothing here runs the Windows branches.
- Nothing can clean up after `kill -9` of the tool, so the leftovers of a killed check stay in the temp folder.
- A mutation count is about the defects I planted. I never plant a defect that needs two edits, and the count says nothing about it. The scan sample is 100 of 29,480, so its 40% could be 30 or 50.
- The 8 gaps in the table above are 7 things nothing checks:
  - the wording of the refusal in a folder that is not under git (`tests/mcp.test.mjs` pins it, and these rows do not)
  - a folder inside a bare repository or a `.git` folder
  - a symlink to a script, and a script named only `.gd` (the scan counts a link that leaves the project and names it under the sheet, `tests/output.test.mjs` pins that, and these rows do not)
  - a restore that cannot write a file by either of its two ways
  - an engine that reads its standard input (the runner gives it none, and the stand-ins never read it)
  - a temp folder that someone removed before the cleanup
- I wrote the properties, the checks, the cases and the reading of the survivors, so one blind spot can sit in all four.

## 6. What the review guide asks for, and what is looked for here

The [section counts](../steam/review-counts.json) come from the [Steamworks review guide](https://partner.steamgames.com/doc/store/review_process) on 8 December 2026. `tools/review-coverage.mjs` sorts each check by what would answer it — the build, the Steamworks back end, the store page, or a person — and counts how many of the ones about the build a shipped rule looks for.

```
node tools/review-coverage.mjs --md
```

The sorting is a judgement written into the tool. It is not a count of features: one section can hold six checks, and a rule that catches two of them is reported as `2/6`, not as a covered section.

| Section | Checks | Looked for by | Still unchecked |
| --- | ---: | --- | --- |
| At Least One Build Configured | 6 | 2/6 by `X011` | the data folder name beside the executable |
| Common Redistributables | 3 | — | a Release build with no debug C++ runtime |
| Achievements Configured | 3 | — | achievements that unlock in the build |
| Installing and Launching | 4 | 1/4 by `X012` | a crash on launch |
| Supported Features | 5 | 1/5 by `X015` | captions for non-verbal audio; stats and leaderboards; the number of players |
| Steam Cloud | 4 | 1/4 by `X013` | a save path the cloud is pointed at; a quota big enough |
| Languages | 3 | — | a translation for every listed language |
| In-app Purchases | 4 | 1/4 by `X014` | sandbox API calls left in; in-app purchases in a demo |
| Other things we check | 2 | — | a prompt to leave a review; an in-app advertisement |

Of the 74 checks in the guide, 34 need the build, 1 needs the Steamworks back end, 35 need the store page, 4 need a person. These are the 34 about the build: 6 have a shipped rule, 28 do not.

### What this shows

- The rules cover about a fifth of the guide's build checks. The other 28 are mostly things only a person or a running build can answer: a crash on launch, whether an achievement unlocks, whether the save synced. That is the honest size of what a static scan can do here.
- The six that do have a rule are the ones whose cause is visible in the files: the export preset packs the data, something turned off the quit button, a write goes outside `user://`, code opens a payment page, a debug branch hides a feature, an editor class ships in a game script.

### What this does not show

- The sorting is mine, and a different reader could call some of the 34 build checks "store page" instead. A section marked `process` may still hold a build problem the rules could see.
- It counts checks the guide lists, not the ones a reviewer applies. A reviewer who knows the engine finds more.
- It says nothing about whether a covered check is covered well. `X012` has a blind spot: one script handling the close request silences it for the whole project. That limit is written in the rule's own detail text and in `README.md` under "What it cannot do".

## 7. The same projects, scanned as a different Godot version

A rule that talks about versions has to move when the version does. `tools/version-drift.mjs` scans the same folder once per version and counts findings per rule, so a rule that ignores the version shows the same number in every column and one that honours it does not.

```
node tools/version-drift.mjs ~/.cache/unslop-godot/corpus/demos-master --godot 4.0,4.2,4.3,4.4,4.6,4.7
```

The official demos on `master`, read six times each:

```
rule      4.0    4.2    4.3    4.4    4.6    4.7
A001       44     44     13     13     13     13
A002       28     22      ·      ·      ·      ·
D003        2      2      2      2      2      2
D004        2      2      2      2      2      2
I001        2      2      2      2      2      2
K001        1      1      1      1      1      1
R003        3      3      3      3      3      3
R005        3      3      3      3      3      3
S003        9      9      9      9      9      9
T001        4      4      4      3      3      ·
V010      244    189    116     89     51      ·
V012        2      3     17     18     18     35
V013        4      4      4      2      2      2
V020       95     16     16      ·      ·      ·
all       443    304    192    147    109     72

140 projects, 14 rules fired, 7 of them moved between 4.0 and 4.7.
```

The same on the `4.3` branch, which is where a project that has not moved yet lives:

```
rule      4.0    4.2    4.3    4.4    4.6    4.7
A001        7      6      4      4      4      4
A002        4      ·      ·      ·      ·      ·
D003        2      2      2      2      2      2
D004        2      2      2      2      2      2
F001        2      2      2      2      2      2
I001        1      1      1      1      1      1
K001        1      1      1      1      1      1
R003        3      3      3      3      3      3
R005        3      3      3      3      3      3
S003        8      8      8      8      8      8
T027        2      2      2      2      2      2
V003        1      1      1      1      1      1
V008        7      7      7      7      7      7
V010       59     26      ·      ·      ·      ·
V012        1      2     16     16     16     16
V013        4      4      4      4      4      4
V020       67      ·      ·      ·      ·      ·
all       174     70     56     56     56     56

115 projects, 17 rules fired, 5 of them moved between 4.0 and 4.7.
```

### What this shows

- The version-sensitive rules move, and in the direction the code says they should. `V020` (syntax newer than the project's Godot) is 95 at 4.0 and none at 4.3, because the demos use `@export`-era syntax that 4.0 parses as an error. `V010` (API newer than the project) falls from 244 to none across the range as the version catches up with the calls. `V012` (deprecated) climbs from 2 to 35 as more of the API acquires a replacement.
- The rules that have nothing to do with a version do not move at all: `D003`, `D004`, `I001`, `K001`, `R003`, `R005`, `S003` are identical in all six columns. That is the control: if a scanner version moved one of these, it would be reading something it should not.
- `V013` at 4.3 and 4.4 loses two findings, and both are right, not a bug. `Node3D.get_global_transform_interpolated` was a real Godot 3.6 method that Godot 4 removed and then brought back in 4.4. Read as 4.3 it is old code; read as 4.4 it is not.
- A project scanned as 4.7 finds nothing in the physics interpolation demo, because every API that demo uses existed by then. The same demo read as 4.0 finds nine: four calls to `physics_interpolation` members and a `reset_physics_interpolation` that did not exist yet. Reading it as the version it was written for is not pedantic, it is the difference between nine errors and none.
- The count of rules that move is small: 7 of 14 on `master`, 5 of 17 on the `4.3` branch. Most rules are about the shape of the code, not the version, which is why a scan without a version is still worth running.

### What this does not show

- It does not prove a moved finding is a correct finding, only that it is version-dependent. What each one says is checked in `tests/fixtures/rules/`, rule by rule.
- The corpus is not a sample of shipped games. It is the official demos, which are kept up to date with `master`, so the `4.0` column is a corpus written for a newer engine read by an older one and gets worse the further back it goes. That is the intended shape of the mistake, not a scoring run.
- `--godot` accepts a version the facts know. A project set to a version between releases snaps to the nearest release, and the tool does not warn about that.

## 8. The engine and the scan, side by side

The engine and the static scan answer different questions, and the demo is a project that runs both ways: 16 scripts, 21 scenes, real assets, a working Godot 4.2.2 binary. `tools/engine-coverage.mjs` loads a copy of it and joins the two reports.

```
node tools/engine-coverage.mjs examples/slop-arena --assets
```

| stage | scan errors | engine messages | explained by the scan | only the engine saw | only the scan saw |
|---|---|---|---|---|---|
| as shipped | 37 | 15 | 15 | 0 | 28 |
| after `fix --tier review` | 13 | 8 | 8 | 0 | 8 |
| after the 14 manual edits | 0 | 0 | — | 0 | 0 |

The join is one file and one line. `check` already tags an engine message with the rule that explains it (`[F002: the scan reports it too]`), and `engineSilent` in `skills/unslop-godot/scripts/lib/engine/check.mjs` is the other direction: a scan error on a file the engine loaded and said nothing about.

### What this shows

- **Every engine message is one the scan already names.** All 15 load errors are tagged with a rule, so the engine adds no finding of its own on this project. That is the demo's design, not a general result.
- **The scan reaches what loading cannot.** The 28 are the errors that only fail when the line runs: a member that does not exist on a typed object, a path that does not exist, an API this version does not have. A project can load clean and still break on the first frame.
- **The counting follows the project, not the tool.** Every stage removes findings from both columns at once. When the manual edits are done, both are empty, which is the honest end state: a clean load and a clean read.

### What this does not show

- It is one project, written to contain these mistakes. A demo that plants a mistake knows where it is.
- It measures errors, not warnings. The engine's warnings and the scan's warnings are not joined here.
- The corpus cannot be measured this way. `tools/scan-corpus.mjs` reads 363 demo and real projects, but they were fetched as scripts and scenes, without art or fonts, so the engine prints one missing-asset message per file and drowns the code. With `--assets` off, `engine-coverage.mjs` sets those aside and says how many; on the corpus that filter leaves almost nothing, which is why the demo is the measurement and the corpus is not.

## 9. Does the fixer keep its promises on code nobody wrote for it?

Section 5 checks the fixer against 23 properties on a model of a project. This checks the four promises that can be seen from outside, on every fixture and on the whole corpus: it writes only source files, a second run changes nothing, nothing is put back when nothing failed, and no fix leaves a new error behind.

```
node tools/fixer-sweep.mjs tests/fixtures/rules ~/.cache/unslop-godot/corpus/demos-4.2 \
  ~/.cache/unslop-godot/corpus/demos-4.3 ~/.cache/unslop-godot/corpus/demos-master
```

| where | projects | fixes applied | files rewritten | wrote a file it must not | second run changed something | left a file behind | left a new error |
|---|---|---|---|---|---|---|---|
| every fixture (472 folders) | 472 | 375 | 97 | 0 | 0 | 0 | 0 |
| the corpus (363 projects) | 363 | 23 | 16 | 0 | 0 | 0 | 0 |

Both runs copy each project to a temporary folder, run `fix --tier review --backup` through the tool's own `applyFixes`, and compare every file by hash before and after. "A file it must not" is anything outside `.gd`, `.tscn`, `.tres` and `.gdshader`, plus anything under `addons/`, `.godot/`, or named `project.godot`, `*.import` or `*.uid`.

### What this shows

- **The rail holds on code the fixer was not written against.** The fixtures are the cases I planted; the corpus is 363 projects written by other people, and the fixer touched 16 files across them without crossing a single line of the rail.
- **The second run is a no-op everywhere**, on 375 real fixture fixes and 23 corpus fixes. A fix that is not idempotent shows up as a file that differs between two runs of the same command.
- **No fix leaves a new error.** The tool's own `uncovered` count — findings that were not there before the fix — is zero at error level in both sweeps. Warnings and advisories are not counted here; a fix is allowed to make a judgment finding visible.

### What this does not show

- It says nothing about whether a fix is *right*, only that it stays inside the rail. Whether the new line compiles, and whether it is still the code the person meant, is the fixture markers' job in `tests/rules.test.mjs` and the engine's job in `tests/engine-safety.test.mjs`.
- The corpus is the official demos. They are correct code that happens to trip 72 findings, so 23 fixes is a small sample: the fixer's interesting cases are the ones in the fixtures.
- It does not run on Windows, and it does not test a fix interrupted by a signal. Those are rows in the ledger of section 5, checked with stand-ins rather than by this sweep.

## 10. A project with the store-review mistakes in it

Section 6 counts which of the guide's checks have a rule. This plants the mistakes and sees whether the rules find them, in the shape they reach a project: [`examples/store-review`](../examples/store-review) is a small harbour game with 12 defects, each one something a build review sends back.

```
node skills/unslop-godot/scripts/unslop.mjs scan examples/store-review
node skills/unslop-godot/scripts/unslop.mjs fix examples/store-review --tier review
node examples/store-review/manual-steps.mjs <copy>
```

| what the review guide asks | planted | found | fixed by `fix --tier review` | needs a decision from a person |
|---|---|---|---|---|
| assets a store can patch: no PCK packed into the executable, no encryption | 3 | 3 `X011` | 0 | 3 |
| a way out: the close button works, or `NOTIFICATION_WM_CLOSE_REQUEST` is handled | 1 | 1 `X012` | 0 | 1 |
| a save the cloud can sync: nothing written beside the executable or to a fixed absolute path | 2 | 2 `X013` | 0 | 2 |
| purchases inside the store's own wallet, no link to another shop | 1 | 1 `X014` | 0 | 1 |
| the same game in a release build as in the editor | 1 | 1 `W006` | 0 | 1 |
| no code that only runs in a debug build guarding play | 2 | 2 `X015` | 0 | 2 |
| a save folder an exported game can write (found by an older rule) | 1 | 1 `K007` | 1 | 0 |
| a class that exists (found by an older rule) | 1 | 1 `A001` | 0 | 1 |
| **total** | **12** | **12** | **1** | **11** |

All 12 are found, on the line the list gives, and the scan adds nothing else: `tests/store-review.test.mjs` runs the same check on a fresh copy. After the one fix and the nine listed hand edits, the scan is down to `2 findings (2 advisories)` and no errors, and the engine reports no errors either.

### What this shows

- **Each rule finds the mistake it was written for, in a project, not just in its own fixture.** The presets are caught in a real `export_presets.cfg` with two presets, the shop link in a button handler, the save paths in three different shapes (`const` text, a `ConfigFile` instance, a path built from `OS.get_executable_path()`).
- **The two-floor split holds.** One of the 12 has a patch; 9 have a written recipe and no patch; 2 are left alone because a debug-only branch is sometimes the point. The example is a working project, so the rules have to be quiet about the rest of it: 6 scripts and 5 scenes with no other findings.
- **The engine sees only one of them.** `check` reports the missing class, because loading the script is enough to fail; the editor class and the read-only save only fail when the line runs. Neither tool replaces the other.

### What this does not show

- It measures whether the rules fire, not whether a reviewer would accept the fixed build. There is no exported build in this repository: the presets are checked as files, not by exporting them.
- The 12 were planted by the person who wrote the rules. The corpus in section 2 is the check that they stay quiet on code nobody planted anything in; this example is the check that they speak up on code that has the mistake.
- Half of the guide's build checks have no rule at all (section 6), so a project that passes this example has not passed a review.

## 11. When the user only says what they see

A symptom often arrives with no error and no code: "player falls through the floor??", "jump stopped working??". Section 2 of `SKILL.md` is the whole router for those messages: a list of things a player says, each followed by the note in `references/domains/` that has the cause. The question here is whether that list points at every note the symptoms in this repository actually need.

The symptoms are the 65 prompts in `evals/triggers.json` that expect this skill, which is the set the routing eval already uses. Each is labelled in `evals/symptom-notes.json` with the note a reader needs, or with nothing when the message is a review request, a request to explain an error message, or a version question. Those labels are one reader's judgement made by reading each prompt, and the tool says so.

```
node tools/symptom-routing.mjs          # the count
node tools/symptom-routing.mjs --gaps   # which notes are missing, and which prompts need them
node tools/symptom-routing.mjs --md     # this table
```

| | before | after |
|---|---|---|
| notes section 2 names | 9 | 13 |
| notes these 65 prompts need | 13 | 13 |
| prompts that need a note | 55 | 55 |
| … and need one section 2 never names | 17 | 0 |

Before, four notes were needed and never named: `gdscript-traps.md` (13 prompts: a name out of scope, a parse error, `yield`, `instance()`), `graphics.md` (2: a shader hint, a jittery camera), `tool-editor.md` (1: an `@export` the inspector does not show) and `navigation.md` (1: agents that walk backwards). Three of those 17 prompts matched a phrase anyway and were sent somewhere that does not have the cause: a `Parse Error: Too many arguments for "move_and_slide()"` went to `physics-movement.md`, an `@export` that never appears in the inspector went to `physics-movement.md` through the word "float", and a name out of scope went to `scene-lifecycle.md` through the word "reload".

The fix is one line of prose. It now names 13 notes with a short example of each symptom, and `tests/symptom-routing.test.mjs` fails if a labelled prompt needs a note the section does not name, if a name in the section is not a note that exists, or if the table here and the prose drift apart.

### What this shows

- **The router covered 38 of the 55 symptoms that need a note, and now covers 55.** The gap was not random: the four missing notes are the four areas a beginner does not have words for. Nobody writes "the identifier is not in scope"; they write "it says Identifier is not declared".
- **The prose is checked against real messages, not against a word list.** The labels come from the prompts this repository already uses to test routing, so the measurement and the eval cannot drift apart.
- **The fix is small.** No new file, no new note: the line gained 37 words and the file grew by nothing, because 43 words came out of other sentences so it still fits its 2,000-word limit (1,992 now).

### What this does not show

- **The labels are one person's judgement.** A different reader would put some prompts elsewhere, especially the ones that are two symptoms at once (`h2-030` is a frozen `RigidBody2D` and a sprite that never falls). The count of "0 missing" is robust — all 13 notes exist and are named — but the exact assignment of prompts is not.
- **Naming a note is not the same as the note being right.** This measures whether the reader is sent somewhere that has the cause, not whether the prose there explains it well.
- **It does not test whether a model follows the list.** The routing eval measures which skill a model picks; this one measures whether the skill's own index points at the right page. A model can still ignore it.

## 12. Does a helper told "this is going to Steam" fix what a review would send back?

Not answered. The task exists and is committed: [`evals/tasks/harbour`](../evals/tasks/harbour) is `examples/store-review` with the answer key removed — 10 defects, 8 controls, 1 engine error, because the mistakes a build review sends back are mostly not parse errors. The protocol, the arms and the scale are in [`evals/PROTOCOL.md`](../evals/PROTOCOL.md) and were committed as `86a61f1` before anything ran:

```
node tools/bakeoff.mjs baseline --tasks harbour
node tools/bakeoff.mjs stage <dir> --tasks harbour --seed 7
```

| Task | Arm | Clean | E | P | D | C | S |
|---|---|---|---|---|---|---|---|
| `harbour` | as given | no | 1 | - | 10 of 10 | 0 of 8 | 3 |
| `harbour` | reference | yes | 0 | - | 0 of 10 | 0 of 8 | 0 |

The four runs did not start. On 2026-12-08 `100x helper run` could not start a helper on this machine: every model the account can start outside MAX mode returns `Excessive Slow Pool Usage` in about two seconds, and every Claude model is a MAX-mode variant that the runner refuses. That is an account limit, not a fault in the task, and it is recorded rather than papered over with a number.

### What this shows

- Nothing about helpers. The task is a real broken project with the ten mistakes in it and eight controls that must survive, so it is ready to score, and the protocol is committed ahead of the result.

### What this does not show

- Anything at all about whether the skill helps a person ship a build. The claim this was meant to test — that a helper with the skill closes the store-review defects — is untested.
- Whether the ten defects are the hard part of the job. Three of them are single flags in `export_presets.cfg`, and a person who knows to look would close them without any tool.

