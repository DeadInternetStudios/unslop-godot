# The JSON output

`--json` makes a command print one JSON document on standard output and nothing else. Progress and complaints go to standard error. The MCP tools return the same documents when you pass `format: "json"`.

`tests/json-docs.test.mjs` runs every command and compares what it prints with the tables below. Add, rename or drop a field without changing this file and that test fails.

## Rules that hold for every document

- Field names are `snake_case`. A key that starts with a capital letter is a Godot class name.
- A line or a column starts at 1. A field that does not apply is `null`, never left out.
- `file` is how Godot names the file (`res://scripts/player.gd`). `path` is the same file relative to the project folder, for a tool that opens it.
- Where present, `schema` is `1`. A new field does not change it. Renaming a field, dropping it or giving it another meaning raises it.
- Exit codes: `scan` returns 1 when a finding reaches `--fail-on` (default `error`). `check` returns 1 when the engine printed an error, and `probe` returns 1 when a node ran differently. All three return 2 when the run did not happen or did not finish. `fix` returns 2 when it refused to write. `lookup` returns 1 when the facts do not have a name (for a target newer than the facts, that does not mean Godot lacks it, and the sentence says so), and `explain` returns 1 when a text of Godot's holds no message it knows. A command that could not start (a bad option, no project) returns 2 and prints one line on standard error, with no document.

## The envelope

`scan`, `check`, `probe`, `playtest` and `report` print the same envelope. Each adds one field or two of its own.

| Field | Type | Meaning |
|---|---|---|
| `tool` | string | Always `unslop-godot`. |
| `version` | string | The version of this tool. |
| `schema` | number | The version of this format. |
| `project` | string | The project folder, as an absolute path. |
| `target` | object | The Godot version the answers are for. |
| `binary` | object or null | The selected engine. `null` for `scan` and `report`. |
| `verification` | string | `engine-verified` when a check ran on the files as they are now and the engine printed no error, with an engine that is not older than the project. `statically-verified` when a scan ran and the check did not meet those conditions. Always `unverified` for `playtest`. |
| `findings` | array | What the run found, in file and line order. Engine findings come after the scan's. |
| `counts` | object | How many findings of each severity. |
| `suppressed` | array | What was set aside on purpose: comments in the code, and engine messages that cannot apply. |
| `timing_ms` | number | How long the command took. |
| `stats` | object or null | What the scan looked at. `null` for `playtest`. |

`scan` adds `internal_errors` and `unused_suppressions`. `check` adds `engine`, `probe` adds `probe`, `playtest` adds `playtest`, and `report` adds `report`.

### target

| Field | Type | Meaning |
|---|---|---|
| `godot` | string | The version the facts answered for, like `4.3`. |
| `source` | string | Where it came from: `flag` (`--godot`), `unslop.toml`, `project.godot`, `godot3` or `default`. |
| `inferred` | boolean | `true` when nothing in the project named a version (`default`, or a Godot 3 project). |
| `known` | boolean | `false` when the facts do not cover the version. The nearest one they cover answered. |

### binary

| Field | Type | Meaning |
|---|---|---|
| `path` | string | The Godot executable. |
| `version` | string | Its version, like `4.4.1`. |
| `status` | string | `stable`, or the pre-release name (`rc1`). |
| `relation` | string | How it compares with the project: `same`, `newer`, `older` or `unknown`. |

### counts

| Field | Type | Meaning |
|---|---|---|
| `error` | number | Findings that stop the game or the script from loading. |
| `warning` | number | Findings that are wrong in a way the game survives. |
| `advisory` | number | Findings worth knowing and not wrong. |
| `unreadable` | number | Scripts the parser could not read in full, which no finding explains. The scan exits 1 when this is not 0, whatever `--fail-on` asks: a script that does not load cannot pass. |

### stats

| Field | Type | Meaning |
|---|---|---|
| `files` | number | Scripts read. |
| `scenes` | number | Scenes and resources read. |
| `shaders` | number | Shaders read. |
| `csharp` | number | C# files of the project's own (not in `addons/`, `bin/` or `obj/`). The scan does not read them. |
| `gdextension` | number | GDExtension files of the project's own. The scan does not read them. |
| `symlinks` | array | Symbolic links in the project that lead to a script, scene, shader or folder outside it, as paths from the project folder (a folder ends with `/`). The scan does not follow links, so it did not read what they lead to. |
| `unreadable` | array | Scripts the parser could not read in full. What it cannot read, no rule sees, so a clean scan of these covers less. A script in Godot 3 syntax is one: Godot 4 cannot read it either. |
| `rules` | number | Rules that ran. |
| `ms` | number | The time the scan took. |
| `excluded` | number | Files left out by `.unslop.toml`. |
| `hidden` | number | Findings left out by `--min-confidence`. |
| `min_confidence` | string or null | The level `--min-confidence` set. |
| `config` | object or null | The `.unslop.toml` the scan read. |

### stats unreadable

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The script, relative to the project. |
| `line` | number | The line of the first thing the parser stopped at. |
| `message` | string | What it stopped at, for example `unterminated string`. |

### stats config

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The name of the file. |
| `ignore` | array | The rules it turns off. |
| `paths_exclude` | array | The paths it leaves out. |

### suppressed

| Field | Type | Meaning |
|---|---|---|
| `rule` | string or null | The rule the comment silenced. `null` for an engine message. |
| `file` | string | `res://` and the path. |
| `line` | number or null | The line. |
| `reason` | string | `suppressed in the code` for a comment, or the explanation for an engine message that was set aside (`Game is an autoload, and the check does not start autoloads`). |

## A finding

The scan and the engine report in the same shape. A finding the scan made has `source: "static"`. A finding the engine printed has `source: "engine"`.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `f-` and eight hex digits. It comes from the rule, the file, the text and the message, so it stays when lines move. Two findings that read the same get different ids. |
| `rule` | string or null | The rule, like `V013`. `null` for an engine message that no rule explains. |
| `family` | string or null | The first letter of the rule. |
| `severity` | string | `error`, `warning` or `advisory`. |
| `confidence` | string | How far to trust the finding. `high`: wrong as written, and no mark on the sheet. `medium`: likely wrong, printed `(likely)`: read the code first. `context`: wrong or fine depending on the rest of the game, printed `(context)`: read the code first. `judgment`: an opinion about the design, not a bug, and the sheet lists it under Advisories. |
| `file` | string | `res://` and the path. |
| `path` | string | The path from the project folder. |
| `line` | number or null | The line. `null` when the engine did not give one. |
| `col` | number or null | The column. `null` for an engine finding. |
| `end_line` | number or null | The last line. |
| `end_col` | number or null | The column after the last character. |
| `evidence` | string or null | The text of the line. |
| `message` | string | What is wrong, in one sentence. |
| `why` | string or null | Why it breaks. |
| `version_context` | object or null | What the rule knew when it made the finding: names, counts, the version a name appeared in. The keys depend on the rule. They are `snake_case`. |
| `fix` | object or null | How to repair it. `null` when there is no repair to describe. |
| `docs` | array | Links to the Godot documentation. |
| `source` | string | `static` or `engine`. |
| `explained_by` | array | Engine findings only: the ids of the scan findings that explain the message. The document leaves out an explained finding and counts it in `engine.errors`, so this is empty. |

### The fix of a finding

| Field | Type | Meaning |
|---|---|---|
| `tier` | string | `auto` (mechanical, keeps behavior), `review` (changes behavior, needs a look), `manual` (steps for a person) or `none`. |
| `kind` | string or null | What `fix` does with it, in one word. `auto`: `fix` makes the change on its own, and it is safe. `review`: `fix --tier review` makes it, and a person reads the diff first. `manual`: no patch exists, a person makes the change and `recipe` says how. `null`: the finding carries no fix. An advisory is a note, so it is `manual` at most. `tier` says how careful the change is; `kind` says whether the tool has a patch for this finding. |
| `recipe` | string or null | The change in words. |
| `auto` | boolean | `true` when `fix` would apply it by itself: `kind` is `auto`. |
| `edits` | array or null | The change as edits. `null` when the repair is not mechanical. |

### An edit

| Field | Type | Meaning |
|---|---|---|
| `start` | number | Where the replaced text starts: an offset into the file as the scan read it. Offsets count UTF-16 units, the way JavaScript counts. |
| `end` | number | Where it ends. |
| `text` | string | What takes its place. |

## scan: the rest

`internal_errors` lists a rule that threw while it ran, with `rule`, `file` and `message`. The scan goes on without that rule, so an entry here means a rule is missing from the result.

### unused suppressions

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The path from the project folder. |
| `line` | number | The line of the comment. |
| `ids` | array | The rules it names. |

## check: engine

| Field | Type | Meaning |
|---|---|---|
| `ran` | boolean | The engine started. |
| `complete` | boolean | Every run finished, with no crash and no time-out. |
| `strict` | boolean | `--strict` was on. |
| `deep` | boolean | `--deep` was on. |
| `files` | object | How many files the run asked about. |
| `checked` | number | How many of them the engine reported loading. |
| `errors` | number | Errors the engine printed, the ones the scan explains included. |
| `warnings` | number | Warnings the engine printed. |
| `only_engine` | number | Errors that no scan finding explains. |
| `unloaded` | array | Files the engine could not load. |
| `notes` | array | Plain sentences about the run: an engine newer than the project, a time-out, a crash. |
| `timed_out` | boolean | An engine run took longer than `--timeout`. |
| `crashed` | boolean | An engine run crashed. No more runs start in the same session. |
| `refused` | boolean | The engine did not start because an earlier run in the same session crashed. |

### engine files

| Field | Type | Meaning |
|---|---|---|
| `scripts` | number | Scripts. |
| `scenes` | number | Scenes and resources. |

## upgrade

The comparison reads one project twice. The files on disk stay at their current revision. Exit 1 means an introduced finding reached `--fail-on` (default `error`) or a script could not be fully parsed. Existing findings do not affect that threshold. Missing facts, changed inputs, a mismatched engine or an incomplete check stop the comparison with exit 2.

| Field | Type | Meaning |
|---|---|---|
| `tool` | string | Always `unslop-godot`. |
| `version` | string | The version of this tool. |
| `schema` | number | The version of this format. |
| `project` | string | Absolute project folder. |
| `from` | object | Baseline endpoint. |
| `to` | object | Destination endpoint. |
| `static` | object | Changes in scan findings. |
| `engine` | object or null | Changes in engine messages, or `null` without `--engine`. |
| `stats` | object | Destination scan [stats](#stats), including any incomplete reads. |

### upgrade endpoint

| Field | Type | Meaning |
|---|---|---|
| `godot` | string | Requested version, for example `4.7`. |
| `source` | string | `flag`, `unslop.toml` or `project.godot`. |
| `inferred` | boolean | Always false. A comparison requires an explicit or configured version. |
| `known` | boolean | Always true. Both endpoints require bundled facts. |
| `facts` | string | Selected stable release. For example, `4.7` selects `4.7.2`, while `4.7.0` selects the original `4.7`. |

### upgrade changes

Each entry is [a finding](#a-finding). Both comparisons match file, line, severity and occurrence count. Static findings also match the rule and exact source span. Engine messages match the diagnostic wording, so a reworded message can move between lists.

| Field | Type | Meaning |
|---|---|---|
| `introduced` | array | Only on the destination. |
| `existing` | array | On both releases, shown as reported on the destination. |
| `no_longer_reported` | array | Only on the baseline. This alone does not establish a fix. |

### upgrade engine

| Field | Type | Meaning |
|---|---|---|
| `from` | object | Baseline engine run. |
| `to` | object | Destination engine run. Both runs must check the same file list. |
| `ignored_dirs` | array | Project-relative folders skipped because they contain `.gdignore`. Literal file references can still bring individual files into the copy. |
| `introduced` | array | Engine messages only on the destination. |
| `existing` | array | Engine messages on both releases. |
| `no_longer_reported` | array | Engine messages only on the baseline. |

### upgrade run

| Field | Type | Meaning |
|---|---|---|
| `path` | string | The executable used for this copy. |
| `version` | string | Exact Godot version. |
| `channel` | string | Always `stable`. |
| `checked` | number | How many loads the checker attempted. |
| `unloaded` | array | Project-relative paths the engine failed to load, including files with only suppressed messages. |
| `suppressed` | array | Diagnostics attributable to the check environment. These stay outside the comparison. |

### upgrade suppressed

| Field | Type | Meaning |
|---|---|---|
| `file` | string | Project-relative path. |
| `line` | number or null | Line of the diagnostic if known. |
| `message` | string | What the engine reported. |
| `reason` | string | Why it was set aside, such as a missing autoload in script mode. |

## probe: probe

| Field | Type | Meaning |
|---|---|---|
| `scene` | string | The scene the probe played. |
| `seconds` | number | Game time per run. |
| `complete` | boolean | Every run finished. |
| `input` | object | The key presses. |
| `sample_step_seconds` | number | The time between two samples. |
| `runs` | array | One entry per engine run. |
| `nodes` | array | Every node the probe followed, failures first. |
| `populations` | array | Scripts that spawned a different number of nodes at the two rates. |
| `summary` | object | Counts of the verdicts. |
| `control` | object or null | The repeat of the first run, which tells a node that differs from a scene that is not the same twice. |
| `engine_errors` | array | Errors the game printed while it ran, once each. Each has `message`, `at`, `file` and `line`. |
| `notes` | array | Plain sentences about the result. |
| `limits` | array | What a probe cannot see. |
| `timed_out` | boolean | A run was cut off. |
| `crashed` | boolean | A run crashed. |

### probe input

| Field | Type | Meaning |
|---|---|---|
| `text` | string | The key presses as `--actions` takes them, like `move_right:0-2`. |
| `actions` | array | The same, one entry per action: `action`, `from` and `to`, in seconds. |

### probe run

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `frame-a`, `frame-b`, `physics-a`, `physics-b` or `control`. |
| `kind` | string | `frame` or `physics`: which rate the pair varies. |
| `label` | string | Like `30 fps` or `120 ticks/s`. |
| `fps` | number or null | The frame rate of the run. |
| `physics_ticks` | number or null | The physics tick rate of the run. |
| `frames` | number | Frames played. |
| `complete` | boolean | The run closed properly and printed more than one sample. |
| `tracked` | number | How many nodes the run followed. |
| `samples` | number | How many times the run read them. |
| `delta_min` | number or null | The shortest frame time seen, in seconds. |
| `delta_max` | number or null | The longest. |
| `timed_out` | boolean | The run was cut off. |
| `crashed` | boolean | The run crashed. |

### probe node

| Field | Type | Meaning |
|---|---|---|
| `path` | string | The node path in the running tree. |
| `class` | string | The node's class. |
| `script` | string or null | Its script. |
| `verdict` | string | The worst of its two comparisons, in the order `fail`, `warn`, `unclear`, `ok`, `still`. `still` means the node never moved, so there was nothing to compare. |
| `drift` | number | The larger drift of the two comparisons. 0 is the same. |
| `follows` | string or null | The path of a node above it that differs too. The node's own difference may be only that node's movement. |
| `partial` | boolean | The probe could compare the node at one rate only: `frame_rate` or `physics_rate` is `null`. |
| `frame_rate` | object or null | The comparison between the two frame rates. |
| `physics_rate` | object or null | The comparison between the two tick rates. |
| `suspects` | array | Scan findings in the node's script that explain the difference. |

### probe comparison

`frame_rate` and `physics_rate` have the same fields.

| Field | Type | Meaning |
|---|---|---|
| `verdict` | string | The verdict for this pair. |
| `drift` | number | The largest gap between the two runs, less the slack of two physics ticks, as a share of the distance the node travelled. Under 0.02 is the same, from 0.1 it is a failure. |
| `what` | string | `position` or `rotation`. |
| `at_seconds` | number | The moment of the largest difference. |
| `gap` | number | The size of that difference: distance in the units of the scene for `position`, radians for `rotation`. |
| `moved` | boolean | The node moved in at least one run. |
| `noisy` | boolean | The repeated run of the first rate differs from the first run for this node, so the difference may not come from the rate. The verdict is then `unclear`. |
| `a` | object | The first run. |
| `b` | object | The second run. |

### probe side

`a` and `b` of a comparison have the same fields.

| Field | Type | Meaning |
|---|---|---|
| `label` | string | Like `30 fps`. |
| `travelled` | number | The distance the node covered. |
| `turned` | number | The angle it turned through, in radians. |
| `end` | array | Where it ended. |

### probe suspect

| Field | Type | Meaning |
|---|---|---|
| `rule` | string | The rule that found the line. |
| `file` | string | `res://` and the path. |
| `line` | number | The line. |
| `message` | string | What the rule said. |

### probe population

| Field | Type | Meaning |
|---|---|---|
| `script` | string | The script of the nodes the game spawned. |
| `kind` | string | `frame` or `physics`. |
| `parent` | string | The node they joined. |
| `parent_script` | string or null | The script of that node. |
| `a` | object | The first run. |
| `b` | object | The second run. |
| `suspects` | array | Scan findings that explain it. |

### probe population side

| Field | Type | Meaning |
|---|---|---|
| `label` | string | Like `30 fps`. |
| `count` | number | How many nodes the game spawned. |
| `first_seconds` | number or null | When the first one appeared. |

### probe summary

| Field | Type | Meaning |
|---|---|---|
| `nodes` | number | Nodes followed. |
| `fail` | number | Nodes with the verdict `fail`. |
| `warn` | number | Nodes with the verdict `warn`. |
| `unclear` | number | Nodes with the verdict `unclear`. |
| `ok` | number | Nodes with the verdict `ok`. |
| `still` | number | Nodes that did not move. |
| `partial` | number | Nodes that agreed, with a comparison at one rate only. |
| `worst_drift` | number | The largest drift among nodes that moved. |
| `populations` | number | Entries in `populations`. |

### probe control

| Field | Type | Meaning |
|---|---|---|
| `complete` | boolean | The repeated run finished. |
| `label` | string | Like `30 fps, again`. |
| `unstable` | number | How many nodes differed from themselves. |

## playtest

`playtest` imports and plays a selected `.tscn` scene on a temporary copy. It runs only import and gameplay, so the envelope has `verification: "unverified"`, `stats: null`, empty `findings` and `suppressed` arrays, and zeroes in `counts`. `playtest.outcome` describes the result for this scene, plan and selected engine. `timing_ms` includes preparation, import, play and cleanup.

- `inspect` exits 0 when a run without steps captures the screen and reports no engine errors.
- `pass` exits 0 when every requested step succeeds and there are no engine errors. Input steps can pass on their own. Use `see`, `scene` or `paused` to assert what happened afterward.
- `fail` exits 1 when the driver returns a valid result and either a step fails or Godot reports an error. The plan stops at its first failed step.
- `incomplete` exits 2 and still prints the document if import or play times out, crashes, is refused after an earlier crash, or exits with a nonzero code. A missing or invalid driver result also gives this outcome. `steps` is empty and `screen` is `null`. Parsed errors and notes can still be available.

Setup errors such as invalid arguments, a missing scene or no usable Godot 4 binary also exit 2, with a diagnostic on standard error and no JSON.

| Field | Type | Meaning |
|---|---|---|
| `outcome` | string | `inspect`, `pass`, `fail` or `incomplete`. |
| `scene` | string | The `res://` path of the scene selected at startup. |
| `requested` | number | Number of steps in the plan. `0` for inspection. |
| `steps` | array | Executed steps in plan order, through the first failed step if there is one. Empty for inspection or an incomplete run. |
| `screen` | object or null | Scene and controls at the end of the run. `null` for an incomplete run. |
| `engine_errors` | array | Parsed Godot errors from import and play, once per message and location. |
| `notes` | array | Strings about the run, including engine version differences and reasons it stopped. |
| `timed_out` | boolean | Import or play ran past the per-run `--timeout`. |
| `crashed` | boolean | Godot crashed during import or play. |

### playtest step

| Field | Type | Meaning |
|---|---|---|
| `step` | string | The verb and value joined by a space, such as `click Play` or `see Ready`. |
| `ok` | boolean | Whether the step succeeded. |
| `detail` | string | What happened, such as the path of a Control found by `see`. |
| `frame` | number | Process frames elapsed since the playtest driver started, counted when the step ends. |

### playtest screen

| Field | Type | Meaning |
|---|---|---|
| `scene` | string | The current scene's `res://` path. Empty if there is no current scene or the scene has no saved path. |
| `paused` | boolean | Whether the scene tree is paused. |
| `controls` | array | Up to 24 buttons, labels and rich text labels that are visible in Godot's scene tree in the main viewport. |
| `omitted` | number | The number of additional controls beyond the limit. |

### playtest control

| Field | Type | Meaning |
|---|---|---|
| `type` | string | The Godot class, such as `Button` or `Label`. |
| `path` | string | The absolute node path in the running scene tree, such as `/root/Menu/Play`. |
| `text` | string | Displayed text, up to 160 characters including the ellipsis when truncated. Controls without text use an empty string. |
| `disabled` | boolean | Whether the control is a disabled button. |

### playtest engine error

| Field | Type | Meaning |
|---|---|---|
| `message` | string | The Godot error message. |
| `at` | string | The location from the diagnostic, including the file and line when Godot prints them. |
| `file` | string or null | The `res://` path when the location names a project file. |
| `line` | number or null | The source line when the location names a project file and line. |

## report: report

| Field | Type | Meaning |
|---|---|---|
| `fixed` | array | What `fix` changed in this session. |
| `safe_fixes` | array | Findings whose fix the tool makes on its own and has not made yet, errors first. `fix` makes them. |
| `review_fixes` | array | Findings whose fix the tool makes when asked for `fix --tier review`, after a person has read the diff, and has not made yet, errors first. They are not work for a person, and not safe to make unasked. |
| `needs_you` | array | What a person has to decide: no patch exists. One entry per finding, errors first. |
| `advisories` | array | Advisories: notes with no fix line. |
| `new_since_first_scan` | number or null | How many findings appeared since the first scan of the session. |
| `how_checked` | array | What ran: the scan and its facts, the engine check, the probe. |
| `markdown` | string | The same report, written for a pull request or a chat. |

### report entry

An entry of `safe_fixes`, `review_fixes`, `needs_you` or `advisories`.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The id of the finding. |
| `file` | string | `res://` and the path. |
| `line` | number | The line. |
| `message` | string | What is wrong. |
| `note` | string | What to do. |
| `severity` | string | As in a finding. |
| `confidence` | string | As in a finding. |
| `tier` | string or null | As in the fix of a finding. |
| `kind` | string or null | As in the fix of a finding. |
| `safe` | boolean | `kind` is `auto`: `fix` makes it without being asked for more. |

## fix

`fix --json` prints this, not the envelope.

| Field | Type | Meaning |
|---|---|---|
| `dry_run` | boolean | The command wrote nothing. |
| `refused` | object or null | Why the command wrote nothing. |
| `passes` | number | How many rounds of scan and fix ran. |
| `applied` | array | The repairs. |
| `reverted` | array | Files put back because the repair made them worse. |
| `skipped` | array | Findings the command did not repair. |
| `uncovered` | array | Findings that are there after the repairs and were not before: the old code hid them. |
| `files` | array | The files that changed, as paths from the project folder. |
| `remaining` | number | Findings left after the last pass. |
| `unreadable` | number | Scripts the last scan could not read in full, with no finding on the line where the parser stopped. Checks never ran on the part it could not read, so `remaining: 0` does not make such a script clean. |

### fix uncovered

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The rule. |
| `file` | string | The path from the project folder. |
| `line` | number | The line, after the repairs. |
| `severity` | string | As in a finding. |

### fix refused

| Field | Type | Meaning |
|---|---|---|
| `code` | string | `dirty` (git has uncommitted changes and there is no backup), `no-git` (there is no git repository and no backup), `changed` (a file differs from the scan) or `write-failed`. |
| `message` | string | What to do about it. |
| `dirty_files` | array | The files git says differ. |

### fix applied

| Field | Type | Meaning |
|---|---|---|
| `pass` | number | The round that made the repair. |
| `file` | string | The path from the project folder. |
| `id` | string | The rule. |
| `line` | number | The line, as scanned. |
| `message` | string | What was wrong. |
| `note` | string | What was done. |
| `tier` | string | `auto` or `review`. |

### fix reverted

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The path from the project folder. |
| `reason` | string | Why the tool put it back. |
| `ids` | array | The rules whose repairs were in that file. |

### fix skipped

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The path from the project folder. |
| `line` | number or null | The line. |
| `id` | string or null | The rule. |
| `reason` | string | Why it was left. |

## version

| Field | Type | Meaning |
|---|---|---|
| `tool` | string | `unslop-godot`. |
| `version` | string | The version of this tool. |
| `facts` | object | The Godot versions the facts cover. |
| `project` | object | What the project says about itself. |
| `binaries` | array | The Godot executables found. |
| `skipped` | array | Godot paths that were named, with `--binary` or in the environment, but could not be used. |
| `chosen` | object or null | The one that would run. |
| `relation` | string | How it compares with the project: `same`, `newer`, `older`, `unknown`, `none` or `godot3`. |
| `mismatch` | string or null | A sentence about the difference, when there is one. |
| `engine_check` | string | `available`, `advisory` (the engine is older than the project) or `unavailable`. |

### version facts

| Field | Type | Meaning |
|---|---|---|
| `first` | string | The oldest version the facts cover. |
| `last` | string | The newest. |
| `count` | number | How many versions. |
| `target` | string | The version you asked about. |
| `known` | boolean | `false` when `target` is newer than `last`. |
| `nearest` | string or null | The version that answered in that case. |

### version project

| Field | Type | Meaning |
|---|---|---|
| `root` | string | The project folder. |
| `name` | string | The name in `project.godot`. |
| `config_version` | number | `config_version` of `project.godot`: 5 is Godot 4, 4 is Godot 3. |
| `godot3` | boolean | The project is a Godot 3 project. |
| `declared` | string or null | The version `config/features` names. |
| `features` | array | `config/features`. |
| `target` | string or null | The version the tool will answer for. |
| `target_source` | string | Where `target` came from, as in the envelope. |
| `inferred_lower_bound` | string or null | A version the project must be at least, read from what it uses. |
| `newer_editor_seen` | boolean | A newer editor than `declared` saved the project. |
| `renderer` | string or null | The rendering method. |
| `csharp` | boolean | The project has C# code, which the scan does not read. |
| `notes` | array | Plain sentences about the project. |

### version binary

An entry of `binaries`, and `chosen`.

| Field | Type | Meaning |
|---|---|---|
| `path` | string | The executable. |
| `full` | string | The whole version string the engine prints. |
| `version` | string | Like `4.4.1`. |
| `minor` | string | Like `4.4`. |
| `channel` | string | `stable`, or the pre-release name. |
| `pre_release` | boolean | The build is not a stable release. |
| `mono` | boolean | The build has C# support. |

### version skipped

An entry of `skipped`.

| Field | Type | Meaning |
|---|---|---|
| `path` | string | The path that was named. |
| `why` | string | Why it could not be used. |

## doctor

| Field | Type | Meaning |
|---|---|---|
| `tool` | string | `unslop-godot`. |
| `version` | string | The version of this tool. |
| `ok` | boolean | No check failed. |
| `checks` | array | One entry per check. |

### doctor check

| Field | Type | Meaning |
|---|---|---|
| `name` | string | What was checked. |
| `status` | string | `ok`, `warn`, `fail` or `info`. |
| `detail` | string | What the check found. |

## init

| Field | Type | Meaning |
|---|---|---|
| `project` | string | The project folder. |
| `workspace` | string | Where the agent files go. |
| `dry_run` | boolean | The command wrote nothing. |
| `actions` | array | One entry per file. |

### init action

| Field | Type | Meaning |
|---|---|---|
| `path` | string | The file. |
| `action` | string | `created`, `updated`, `unchanged`, `skipped`, `would create` or `would update`. |
| `note` | string | What the file is for. |

## new

`new --json` prints the fields below. A successful copy or dry run exits 0. An invalid destination or a copy failure exits 2 with a diagnostic on standard error and no JSON.

| Field | Type | Meaning |
|---|---|---|
| `project` | string | Absolute destination folder, with existing parent links resolved. |
| `template` | string | Always `raincut`. |
| `dry_run` | boolean | `true` when the command lists the proposed copy without creating files or folders. |
| `files` | array | Sorted paths of files copied or planned, relative to `project` and joined with `/`. |
| `project_file` | string | Absolute path to the copied or planned `project.godot`. |

## lookup

One document for one name, and an array of them for several names. Which fields are there depends on what the name is.

| Field | Type | Meaning |
|---|---|---|
| `query` | string | What you asked. |
| `target` | string | The version you asked about. |
| `answered_for` | string | The version of the facts that answered. It is `target`, unless the facts do not cover `target` (newer than 4.8, say). Then it is the nearest version they do cover. |
| `found` | boolean | The tool knows the name, from Godot 4 or from Godot 3. |
| `kind` | string | What you asked about: `class`, `member` (`Class.member`), `member-name` (a member name with no class), `global` (a global function or constant), `annotation`, `godot3` (a Godot 3 name), `unknown` or `empty`. |
| `member_kind` | string | For a `member`: `method`, `property`, `signal` or `constant`. |
| `symbol` | string | The name as the facts spell it. |
| `owner` | string or null | The class it belongs to. |
| `classes` | array | The classes that have a member of this name. |
| `inherits` | array | The classes a class inherits from. |
| `exists_in_target` | boolean | It exists in the version in `answered_for`. |
| `added_in` | string or null | The first version that has it. |
| `removed_in` | string or null | The first version that does not. |
| `deprecated_in` | string or null | The version that deprecated it. |
| `note` | string or null | The engine's own note. |
| `replacements` | array | What to use instead. |
| `compat_name` | string or null | The name that still works as an alias. |
| `signature` | string | The declaration, written as GDScript writes it. |
| `godot3` | array | Rows of the Godot 3 rename tables that name this word. |
| `removed_from` | object | A Godot 3 name that no Godot 4 version has. |
| `did_you_mean` | array | Near names, when the tool does not know the name. |
| `sentence` | string | The answer in one sentence. |

### lookup removed from

| Field | Type | Meaning |
|---|---|---|
| `owner` | string | The Godot 3 class it was on. |
| `kind` | string | What it was. |
| `tag` | string | The Godot 3 release the tool read it from. |

## explain

`explain <ID>` prints one rule, which this section and the two after it describe. `explain "<message>"`, `explain --log <file>` and `explain -` read text from Godot and print the document under [explain message](#explain-message).

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The rule. |
| `family` | string | Its first letter. |
| `title` | string | A short name. |
| `status` | string | `shipped`, `covered`, `planned`, `engine`, `checklist` or `reference`. |
| `severity` | string | As in a finding. |
| `confidence` | string | As in a finding. |
| `tier` | string | As in the fix of a finding. |
| `summary` | string | What the rule finds. |
| `why` | string | Why it matters, in a short paragraph. This is the `why` of a finding. |
| `detail` | string or null | What was measured, and where the rule stops. `null` when the rule has nothing to add. |
| `example` | object | A planted case. |

### explain example

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The fixture it comes from. |
| `line` | number | The line of the mistake. |
| `code` | array | The lines around it. |
| `message` | string | What the scan says there. |
| `docs` | array | Links to the Godot documentation. |
| `fix` | object | The repair. |

### explain fix

| Field | Type | Meaning |
|---|---|---|
| `tier` | string | As in the fix of a finding. |
| `before` | array | The lines before. |
| `after` | array | The lines after. |
| `note` | string | The repair in words. |

### explain message

What a message from Godot means. The text can be one message or a whole log. Lines that are not messages, such as the banner with the version, do not count as messages.

| Field | Type | Meaning |
|---|---|---|
| `godot` | string | The version the answers are for. |
| `godot_from` | string | Where it came from: `flag` for `--godot`, `project.godot`, `default` for a project that names no version, `godot3` for a Godot 3 project, or `none` when there is no project. |
| `entries` | number | How many items the reader found in the text: messages, repeats and other lines. |
| `ignored` | number | How many of those were not messages and were left out. |
| `messages` | array | The messages the tool knows, in the order of the log, one for each message that differs. |
| `unmatched` | array | The messages it does not know. |

### explain message entry

A message that Godot printed again from the same place is one entry with a `count`.

| Field | Type | Meaning |
|---|---|---|
| `kind` | string | The kind of message, such as `node-missing` or `no-such-method`. |
| `title` | string | The kind in a few words. |
| `evidence` | string | `run` when an engine printed this kind in the runs that `docs/runtime-messages.md` records. `source` when the wording comes from the engine's source and no run has shown it. |
| `level` | string | How Godot printed it: `error`, `warning`, `script-error`, `script-warning` or `text` for a line with no prefix. |
| `message` | string | The text, without the prefix. |
| `count` | number | How many times it appeared. |
| `line` | number | The line of the text where it first appeared. |
| `where` | object or null | The place in the project that Godot named. |
| `code` | string or null | The line of that file, when the project has it and it lies inside the project. |
| `means` | string | What the message says, in plain words. |
| `cause` | array | What usually causes it. |
| `fix` | array | What to change. |
| `notes` | array | What the facts and the project add: a Godot 3 name, a version, a function the script declares. |
| `rules` | array | The rules whose scan finds the same mistake in code. |
| `follows` | object or null | An earlier message that this one is a result of. |

### explain message where

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The file as Godot named it, or only its name when the editor printed it so. |
| `line` | number | The line. |
| `function` | string or null | The function that was running. |

### explain message rule

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The rule. |
| `title` | string | A short name. |

### explain message follows

| Field | Type | Meaning |
|---|---|---|
| `kind` | string | The kind of the earlier message. |
| `message` | number | Its place in `messages`, counting from 1. |

### explain message unmatched

| Field | Type | Meaning |
|---|---|---|
| `message` | string | The text, without the prefix. |
| `level` | string | As in an entry. |
| `count` | number | How many times it appeared. |
| `line` | number | The line of the text where it first appeared. |
| `where` | object or null | As in an entry. |

## rules

| Field | Type | Meaning |
|---|---|---|
| `tool` | string | The version of this tool. |
| `counts` | object | How many rules there are. |
| `statuses` | object | What each status means. |
| `rules` | array | One entry per rule. |

### rules counts

| Field | Type | Meaning |
|---|---|---|
| `total` | number | Every rule the catalog lists. |
| `shipped` | number | Rules that scan. |
| `covered` | number | Rules that another rule already covers. |
| `planned` | number | Rules the catalog lists that do not scan yet. |
| `engine` | number | Rules for the engine to tell. |
| `checklist` | number | Rules for the review checklist. |
| `reference` | number | Background. |
| `shipped_by` | object | The shipped rules counted by `severity`, `tier`, `confidence` and `family`. |

### rules entry

A rule that scans has no `detect`, `page`, `same_as` or `versions`. A rule that does not scan yet has no `severity`, `tier` or `confidence`, or has them as `null`.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The rule. |
| `family` | string | Its first letter. |
| `title` | string | A short name. |
| `status` | string | As in `statuses`. |
| `severity` | string or null | As in a finding. |
| `tier` | string or null | As in the fix of a finding. |
| `confidence` | string or null | As in a finding. |
| `summary` | string | What the rule finds. |
| `detect` | array | How a rule that does not scan yet would find it. |
| `page` | string | The page of the catalog it is on. |
| `same_as` | string | The rule that covers it. |
| `versions` | string | The versions it applies to. |

## facts

| Field | Type | Meaning |
|---|---|---|
| `tool` | string | `unslop-godot`. |
| `version` | string | The version of this tool. |
| `facts` | object | What the facts are and where they came from. |

### facts facts

| Field | Type | Meaning |
|---|---|---|
| `source` | string | The repository the facts come from. |
| `generator` | string | The script that made them. |
| `generator_hash` | string | A hash of that script and what it imports. |
| `first` | string | The oldest version. |
| `last` | string | The newest. |
| `count` | number | How many versions. |
| `target` | string | The version you asked about. |
| `answering_with` | string | The version that answers for it. |
| `known` | boolean | `false` when `target` is newer than `last`. |
| `nearest` | string or null | The version that answers in that case. |
| `versions` | array | One entry per version. |

### facts version

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The version, like `4.4.1`. |
| `tag` | string | The git tag it comes from. |
| `classes` | number | How many classes it has. |
| `symbols` | number | How many members it has. |
| `deprecated` | number | How many of them the engine deprecates. |
| `commit` | string | The commit of the tag. |

## hook

`hook` answers an agent host, so it does not print a document of this format.

- Cursor gets `{"additional_context": "…"}`, or `{}` when the hook has nothing to say.
- Claude Code gets the text on standard output for `session-start`. For `post-edit` the text goes to standard error and the exit code is 2, which is how Claude Code hands it to the model.
- With nothing to say, and after any failure inside the hook, the hook prints nothing and exits 0.

## mcp

`mcp` serves the commands over the Model Context Protocol on standard input and output. Each tool takes the options of its command as arguments, and a `format` of `text` (the default) or `json`. With `json`, the `structuredContent` of the result is the document of that command, as described above. `mcp --list` prints the tools and exits.

A command that exits 0 or 1 gives an answer. Any other exit code makes the tool result an error.
