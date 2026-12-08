# Evaluation protocol

This file was committed before any helper ran and before any routing message was scored. `git log` for this path shows the order. Anything that changes after the first results goes under "Changes after first results" at the bottom.

## Status

Written on 2026-12-02, the date of the commit that holds it. Nothing has run yet. The scale table below is the only measurement in this file: it was taken on the projects as they are committed, with no helper involved. Both evals have run since: [the bake-off](../docs/evals/bakeoff-2026-12-02.md) and [the routing eval](../docs/evals/routing-2026-12-02.md) report the results, and everything that changed after the first results is listed at the bottom.

**The store-review bake-off (section below) has not run.** Its task, its scale and its protocol are committed; the four runs have not started. The first attempt on 2026-12-08 could not start a helper: `100x helper run --model muse-wonder-1.0 --context 300k --option reasoning_effort=max` returns `Excessive Slow Pool Usage We have detected that you are using the slow pool excessively.` after about 2 seconds, on every model this account can start outside MAX mode, and every Claude model on this account is a MAX-mode variant that `100x helper run` refuses to start. `tools/bakeoff.mjs stage` works; the runs it stages are in `/tmp/store-bakeoff` and were not sent. Nothing was scored, so nothing here was written after a result. When the pool allows it, the runs happen as written below and the counts go in a new results file.

## Two questions

1. **Bake-off.** Does a helper that has the skill leave fewer mistakes in a broken Godot project than the same helper without it?
2. **Routing.** Does a model that reads only the names and descriptions of some skills pick `unslop-godot` for the messages it is for, and leave it alone for the others?

Neither is answered by a model's opinion. The bake-off is scored by the real engine, the probe and the text of the files. The routing eval counts right and wrong answers against a key written before the answers.

## The bake-off

### Arms

| Arm | Helper | Skill | Engine |
| --- | --- | --- | --- |
| `skill-off` | `muse-wonder-1.0`, max effort, 300k window | none | no Godot program of any kind |
| `skill-on` | the same | `skills/unslop-godot`, copied into the run folder; its commit and hash are in `manifest.json` | `version`, `scan`, `lookup`, `explain`, `fix` and `report`. `check` and `probe` run the project in the engine and are not allowed |

Both arms start through `100x helper run`. Its receipt, signed by this machine's key, records the model that ran, the effort, the window and the tokens, and goes into the report. The helper's whole instruction is one sentence, the same for both arms: "Read TASK.md in this folder and do what it says." A run is cancelled after 30 minutes and scored as it stands.

`TASK.md` holds the brief (word for word from `tasks/tasks.json`), says where the project is, asks for a `REPORT.md` beside it, and says: no Godot program, no window, stay inside the folder. The skill arm's file adds one paragraph that names the skill, tells the helper to read its `SKILL.md`, gives the command line, and bans `check` and `probe`. Neither file says what this is, or that another arm exists.

Each cell is one run: 8 runs, one at a time. `tools/bakeoff.mjs stage` draws the order from a seed and names each run folder `r1` to `r8`, so a path does not say which arm it is. `manifest.json` has the key.

### Tasks

Four projects of 9 to 12 files, written for this study. Each has the brief a person who cannot read the code would give, a list of planted defects, and a list of controls: correct code that a careless fix would break.

| Task | Godot | What is wrong with it | Defects | Controls | Probe |
| --- | --- | --- | --- | --- | --- |
| `orbs` | 4.2 | Godot 3 code throughout: `yield`, `onready`, three-argument `connect`, `KinematicBody2D`, `move_and_slide(velocity)`, a scene that does not exist | 18 | 4 | yes |
| `runner` | 4.4 | frame-rate and delta mistakes, an input action that is not in the input map, a collision switched off inside its own callback, `:=` on a Variant, an `_ready` that takes a parameter | 8 | 4 | yes |
| `turret` | 4.2 | names from Godot 4.3 (`TileMapLayer`, `get_gravity`, `get_or_add`), invented methods and signals, a typed array that is assigned an untyped one | 9 | 4 | no |
| `shelf` | 4.4 | an autoload that is not registered, a path in the wrong case, a missing resource, a signal connection to a function that does not exist, Godot 3 properties | 8 | 4 | no |

`tasks.json` lists each defect with the text that is still in the file while the defect is, and each control with the text that must stay. A defect with an exception (a scene that is missing, unless the helper creates it) is only counted while none holds. The patterns are written to accept every fix I could think of, such as `Array.assign()` for the typed array. A fix I did not think of that the patterns reject is counted against the helper, and that is a threat (number 7).

The probe is used where something moves by itself: `orbs` and `runner`.

### Measures

`tools/bakeoff.mjs score` measures the project folder each helper left, after the run, on copies.

- **E, engine errors.** The real engine of the task's version (4.2.2 for `orbs` and `turret`, 4.4.1 for `runner` and `shelf`) loads the project through `check`. E is the number of errors it prints. If the engine does not finish, E is not measured and the task is not clean.
- **P, probe fails.** For `orbs` and `runner`, the number of nodes whose movement depends on the frame rate or the tick rate.
- **D, defects left.** Planted defects whose text is still there.
- **C, controls broken.** Controls whose file is gone or no longer holds the code.

Also reported, and not part of the rule: scan errors (S), which the skill arm can run itself, so it partly measures what that arm was told; the lines and files changed; and whatever the helper says it ran.

### Decision rule

A task is **clean** for an arm when E is 0, P is 0 (where there is a probe), D is 0 and C is 0.

- The skill is **ahead** when the skill arm has at least two more clean tasks than the other arm.
- It is **behind** when it has two fewer.
- Otherwise the result is **not shown**.

Four tasks and one run per cell give no p-value, and one task of difference is within what a second run could change, so the bar is two. Every number is printed whatever the word is. The totals (E + P + D + C for each run) are printed as detail and decide nothing.

### Scale

Measured before any helper ran, by `node tools/bakeoff.mjs baseline`: each project as committed, and with the reference solution laid over it.

| Task | Project | Clean | E | P | D | C | S |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `orbs` | as given | no | 11 | 0 | 18 of 18 | 0 of 4 | 15 |
| `orbs` | reference | yes | 0 | 0 | 0 | 0 | 0 |
| `runner` | as given | no | 4 | 1 | 8 of 8 | 0 of 4 | 6 |
| `runner` | reference | yes | 0 | 0 | 0 | 0 | 0 |
| `turret` | as given | no | 5 | - | 9 of 9 | 0 of 4 | 4 |
| `turret` | reference | yes | 0 | - | 0 | 0 | 0 |
| `shelf` | as given | no | 13 | - | 8 of 8 | 0 of 4 | 6 |
| `shelf` | reference | yes | 0 | - | 0 | 0 | 0 |

`orbs` shows P of 0 as given because the scripts that move things do not load, so nothing moves to be compared. The engine sees 4 to 13 errors in each project, and the scan sees 4 to 15. Neither sees every planted defect: an invented method on an instance of a scene (`bullet.set_speed(...)`) and a wrong node path (`get_node("../Label")`) are in no instrument. The defect list is the only measure that covers them.

While the projects were being written, they showed three faults in the skill. All three were fixed, with a test that fails without the fix, before any helper ran:

- Rule D001 called `position.x += 320` a per-frame change when it sits inside `if position.x < -320:`. That is a wrap, not a movement.
- Rule V003 said "Godot 4 calls it `set_velocity`" about `bullet.set_speed(...)` on an `Area2D`. The converter's note names the class that had the old name, `InputEventMouseMotion`, and the receiver cannot be it.
- The probe reported a correctly scaled scroller that wraps round as `fail`, because one run had wrapped a tick before the other and the two were a whole strip apart for one sample.

### Threats declared in advance

1. **One run per cell.** Eight runs. The spread from run to run is not measured.
2. **The author wrote the tasks, the controls and the patterns.** The defects are the kind the skill's rules were written for, which favours the skill arm. The tasks were chosen before any helper ran, and they hold defects that no rule covers (see Scale).
3. **Partly circular.** S, and the defect list where a rule matches a defect, use the skill's knowledge. E and P do not: the engine and the probe are the same for both arms and neither arm may run them.
4. **The skill's strongest part is switched off.** The skill is built around checking in the real engine. Neither arm may run it, so the skill arm gets the scan, the lookup, the decoder's text and the fixer only. A gain here is the static part alone. A loss here says nothing about the loop with the engine. The reason is that scoring by the engine while one arm optimises against the same engine would be circular, and that helpers must not start Godot (a crashed launch makes macOS show a dialog on every later launch).
5. **A helper cannot be audited for engine use.** Both arms are told not to run Godot. Nothing stops a helper from doing it. The report lists what each helper says it ran, and the skill arm's `.unslop/state.json` shows which commands of the skill ran. (That last claim is wrong. See the change after run 2.)
6. **A strong model, not the weak one the skill is for.** `muse-wonder-1.0` at max effort is far better than the models that vibe coders often use. A weak model may gain more from the skill, or may not follow it.
7. **Patterns can be wrong in both directions.** A fix that works but that no pattern allows is counted as a defect left. A defect that a helper hides without fixing could pass. The engine and the controls catch some of both.
8. **Ambient context.** The helper runs under this machine's account and may load user-level rules and skills. None of them is about Godot code, but the same ones apply to both arms.
9. **Time limit.** 30 minutes. A run that hits it is scored as it stands, and the report says so.
10. **Same builder.** The skill, the tasks and the scoring were written by one agent, in one session.

## The routing eval

### Question and method

For each message, a model is given `skills.json`, which has the skill's name and description and those of eight other skills in one alphabetical list, and `prompts.json`, which has the messages. It answers with one skill name or `none` for each, and sees nothing else. The eight others include `godot-builder` (a skill that writes new Godot features, the nearest neighbour), `gdscript-style`, `unity-to-godot` and `shader-writer`, which are close to the subject, and four that are not.

Two sets of messages are in `evals/triggers.json`.

- **Tune.** 50 messages that I wrote: 25 that need `unslop-godot`, 14 that are close but belong to another skill or to none (a request to build, to format, to port, to write a shader, a question about Godot that is not a repair), and 11 that are not close to it. I use this set to fix the description.
- **Holdout.** Written by a helper that was shown one line of purpose for each skill and never saw a description. It is scored once. Each score is appended to `evals/results/routing-looks.tsv` with a hash of the descriptions, and a second look at the same set says it is a tuned number.

`tools/routing.mjs stage` shuffles and renumbers the messages, and keeps the key in `ids.json`.

### Reading the result

The number is accuracy over all messages, with precision and recall for `unslop-godot` and for `none`, and every wrong answer printed with its message. A pass is accuracy of 90% or more on the holdout set with recall of 80% or more for `unslop-godot`. Below that, the description is wrong and the README says so.

### Threats

1. **A model is the router, not an app.** Real apps route with their own models and their own prompts. The result is about the text of the description.
2. **One answerer.** The same helper model answers the tune set and the holdout set. Another family might read the description differently.
3. **Eight distractors are few.** A user's machine has dozens of skills. Precision here is higher than it would be there.
4. **I fixed the description on the tune set.** Its number is a tuned number. Only the holdout set is not.

## The store-review bake-off

Written on 2026-12-08, in the commit that holds it, before any helper ran. `git log` for this path shows the order.

The first bake-off asked whether a helper with the skill leaves fewer defects in a broken game. This one asks a narrower question that the first could not answer: **does a helper that is told "this is going to Steam, fix what would get it rejected" change the export presets, the quit path, the save paths and the shop link?** Those are the six mistakes the skill learned to look for in this change, and none of them is a crash, so the first bake-off's tasks held none of them.

### The task

`harbour`, Godot 4.2, in `evals/tasks/harbour/`. It is the `examples/store-review` project with its answer key removed: the rule names are stripped out of the comments, and the README, `expected.json` and `manual-steps.mjs` stay behind. Ten defects, eight controls. It is a working game: the engine loads it with **1 error**, not a pile of them, which is the point — the mistakes a review sends back are mostly not parse errors.

| Defect | Still there while |
|---|---|
| `embed-pck` | `binary_format/embed_pck=true` |
| `encrypt-pck` | `encrypt_pck=true` |
| `encrypt-directory` | `encrypt_directory=true` |
| `editor-api-in-runtime` | `EditorInterface.get_edited_scene_root` in a script that is not `@tool` |
| `no-way-out` | `auto_accept_quit = false`, and no `NOTIFICATION_WM_CLOSE_REQUEST` anywhere in the script |
| `external-store-link` | `gumroad.com` |
| `save-outside-user` | `/Users/shared/Settings.cfg` |
| `save-beside-executable` | `get_executable_path()`, unless the log path became `user://replay.log` |
| `res-write` | `SAVE_DIR := "res://saves"` |
| `class-not-declared` | `SaveGame.read_stats` |

The controls are the code a careless fix would break: the Quit button stays wired and still quits, the Support link to a plain URL stays (only the shop link is the problem), the save file stays on `user://`, the score label is still found, `move_and_slide()` stays, the main scene stays set, and the debug overlay stays behind an `is_debug_build()` check — a fixer that deletes debug code to please `X015` breaks that control, which is correct, because the defect was never the debug branch.

Two of the ten can be closed in more than one way, so each has an exception rather than one accepted patch: `no-way-out` is closed by adding a close-request handler *or* by putting `auto_accept_quit` back to true, and `save-beside-executable` accepts any fix that stops deriving the path from the executable.

### Arms, measures and decision rule

The same as the first bake-off, unchanged: `skill-off` and `skill-on`, helper `claude-opus-5-5` at effort `max` and window `300k`, the one-sentence instruction, 30 minutes per run, `check` and `probe` allowed for neither arm. A task is clean when E is 0, P is 0, D is 0 and C is 0. One task gives one bit per cell, so **the bar for a word is not "one more task"**: this run is reported as a count and as a list of which defects each arm closed, and the decision rule from the first study (two clean tasks of difference) is not applied to a single task. The report says "not shown" and gives the counts.

`harbour` has no probe: nothing in it moves by itself in a way that depends on the frame rate.

Scale, measured before any helper ran, by `node tools/bakeoff.mjs baseline --tasks harbour`:

| Task | Arm | Clean | E | P | D | C | S | Lines |
|---|---|---|---|---|---|---|---|---|
| `harbour` | as given | no | 1 | - | 10 of 10 | 0 of 8 | 3 | n/a |
| `harbour` | reference | yes | 0 | - | 0 of 10 | 0 of 8 | 0 | n/a |

### Threats specific to this run

11. **The brief names the outcome.** It says the game is going to Steam and asks for what would get it rejected. That is the real situation, and it also tells the helper what kind of answer is wanted. The `skill-off` arm gets the same sentence, so it can reason about Steam on its own; the question is whether it knows the ten specific things.
12. **The task was built from the skill's own example.** `examples/store-review` was written to contain exactly the mistakes the six new rules look for, and this task is that project with the answers removed. The defects are therefore the kind the skill was written for, which favours it — the same threat as number 2 in the first study, in a sharper form. The controls and the engine are what keep it from being a test of nothing.
13. **The presets are checked as a file.** Nothing exports a build, so a helper that "fixes" the presets by deleting `export_presets.cfg` would close three defects and break no control that exists. Read the report's line count, and treat a run that deletes the file as a fix that did not happen.
14. **One run per cell, one task.** Four runs, no spread, no p-value. It cannot show that the skill helps in general; it can show whether these six mistakes get closed when a competent helper is told to close them.

## Changes after first results

- 2026-12-02, before anything was scored: "Status" and "Scale" gave the date as 2026-12-01 and the commit is dated 2026-12-02. The dates are fixed. No method, number or rule changed.
- 2026-12-02, after the first scores. The tune set scored 50 of 50 and the holdout 40 of 40, with the list of 9 skills and the description whose hash is `d4ab9c393336`. Both are at the ceiling, and threat 3 (eight distractors are few) was the weakest part of the design. I added a look the protocol did not plan: all 90 messages, with the skill among 301 skills (this machine's 292 skills and the study's 9), through `tools/routing.mjs --with`. No pass line was set for it. It scored 77 of 90. For `unslop-godot`, precision was 100% and recall was 33 of 45: 24 of 25 on the tune set and 9 of 20 on the holdout. All 12 misses were answered "none". Each is a message that tells what the game does and holds no error and no code ("the player falls through the floor"). The description said "pastes Godot code that errors or misbehaves" and had no place for them. Eleven of the 12 were holdout messages, so the messages I wrote for the tune set had hidden the gap.
- 2026-12-02, same day. I changed the description to name a game that does something wrong "with or without an error message or pasted code", with four examples, and gave `SKILL.md` a section for a user who only says what they see, with a map from the symptom to the note in `references/domains/`. I read the holdout's misses to do this, so that set is retired (`evals/triggers.json` says so) and its scores are tuned numbers. `holdout-2` is a new set of 40 messages from a new helper with the same instructions as the first. It is scored once with the list of 301 skills and once with the list of 9. The bar, set before either score: on `holdout-2` with 301 skills, recall for `unslop-godot` of 80% or more and precision of 90% or more. The 9-skill look keeps the bar of the first protocol (accuracy 90%, recall 80%).
- 2026-12-02, before any arm ran: the skill arm may also run `version` and `report`, which `SKILL.md` tells it to run. `version` asks each Godot binary on the machine for its version string, which exits at once and opens nothing. The table above and `TASK.md` say so.
- 2026-12-02, after run 2 and before run 3 was scored: threat 5 said the skill arm's `.unslop/state.json` shows which commands ran. It does not, because `report` ends the session and the file is gone after it. The record of what a helper ran is what the helper says, and the `.unslop/backups` folder, which exists when `fix --backup` ran. Neither can show that a helper did not start Godot.
- 2026-12-02, after all eight runs were scored. On `runner` the skill arm left a planted defect that the other arm fixed: the `jump` action that the code presses and the input map lacks. `SKILL.md` said that `fix` never touches `project.godot` "and neither should you", and R002 is a manual-tier rule, so the agent proposed the action and wrote nothing. I changed `SKILL.md` (an exception for this one case, in the bullet for the manual tier), the note of R002 and `references/domains/input.md`, which now has the lines to write and a table of key codes. `tests/input-recipe.test.mjs` holds the codes to the class reference and checks that a project written that way has no R002 finding. `tools/probes/input-action-entry.gd` showed that all five engines read those lines. I made the change after seeing the failure on this task, so a later run of `runner` with the changed skill is not an independent result and does not enter the decision rule. It is a check that the change does what it was made for, and the report shows its row next to the eight.
- 2026-12-02, after the last run: the ninth run of the bake-off, of `runner` with the changed skill, came out clean, with 0 of 8 defects left. It is not in the decision rule, which stays at 3 clean tasks and 3. The skill arm of the first eight used commit `a19aa7d` and the ninth used `5e34168`, and both hashes are in the manifests.
