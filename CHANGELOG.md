# Changelog

This file lists what changed in each version of unslop-godot. It follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the version numbers follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.4.0 - 2027-01-01

[Raincut](docs/releases/v0.4.0.md) ships with a playtest that beats its three opponents. You can run the same kind of test on a menu, input or scene transition in your own game.

### Added

- `new <folder>` copies the editable Godot 4.8 game into a new or empty folder. One clean hit ends a duel and one life has to carry you through all three. Try Survival or [change a rival's opening move](skills/unslop-godot/assets/raincut/README.md#make-one-change).
- `playtest` lists the controls on a trusted game's starting screen. Add `--step` or `--plan` to click buttons, send InputMap actions and check text, scenes or pause state. Godot runs on a temporary copy. A failed click can name the control that intercepted it.
- The `unslop_playtest` MCP tool and `/playtest` command expose the same workflow to agents. The [JSON format](docs/json.md) keeps step evidence separate from static and engine verification.

### Fixed

- Multiline scene values now keep their original edit offsets in CRLF files. F002 skips quoted examples and comments when checking resource references.
- Engine discovery finds a single `godot` or `godot4` executable on PATH and recognizes the versioned Godot 4.8 application on macOS.
- The runtime error parser retains multiline messages and errors without a trailing source location.

## 0.3.0 - 2026-12-16

Version 0.3.0 adds two-release comparisons for Godot 4. Existing installations can update from this checkout with `node skills/unslop-godot/scripts/unslop.mjs init /path/to/game --copy --update`.

### Added

- `upgrade --to 4.8` and the `unslop_upgrade` MCP tool compare two Godot 4 releases without editing the project or replacing its repair history. Add `--engine` to compare loads on separate copies with both matching stable engines.
- Seven checks cover 3D world callbacks (V014), overlapping fullscreen shortcuts (V015), script classes in `ClassDB.can_instantiate` (V016), inheritance from an inner class (V017), newer project settings (V021), texture streaming on the Compatibility renderer (P004) and invalid SpinBox formats (U011).
- Version checks now cover stored scene and resource types, properties and theme items, the fullscreen input action and changes to method signatures. The [4.8 guide](skills/unslop-godot/references/godot-4.8.md) includes migration examples and ways to reproduce behavior changes.

### Fixed

- An explicit patch zero such as `4.7.0` selects the original stable tag. `4.7` continues to use the newest bundled patch.
- The version guide preserves manual blend-space triangles. A 4.8 save and reload retained them even though the property disappeared from the class reference.
- Internal symbolic links in temporary copies now resolve inside the copy, including a linked `override.cfg`. Engine checks refuse links with missing or external targets before loading project code.
- `check` and `probe` skip raw asset packs under `.gdignore` (8.8 GB in the original report) while keeping dependencies referenced by literal paths. Files reached only through dynamic paths can still be absent from a copy.
- Their cleanup no longer fails with `ENOTEMPTY` when the project has a read-only folder, which is common in unpacked asset packs. The copy keeps each folder's mode, so the temp tree is made writable and removed on a second try. `tests/sandbox.test.mjs` covers both.

## 0.2.0 - 2026-12-14

Facts through Godot 4.8 stable, six new store-facing rules (X011-X015, W006), and a scan that fails when a script does not read cleanly instead of passing silently. Entries below that mention 4.8-rc1 are the record as it stood then; the newest facts end at 4.8 stable.

Published on 2026-12-08, after reading the Steamworks [Store Page and Build Review Process](https://partner.steamgames.com/doc/store/review_process). A store tests the build, and every test it runs has a cause in the project, so six of those causes are now rules. The ones that only the store page decides, such as screenshots, capsule art, pricing and review text, stay out.

### Godot 4.8

Godot 4.8 shipped stable, so the facts now end there: 27 stable tags, 4.0 to 4.8. At 4.8 the class reference has 1,112 classes and 24,949 names, against 1,078 and 24,402 at 4.7.2. Everything that reads the facts moved with them: `unslop facts`, `lookup`, the V010, V011 and V012 rules, and the advice a project newer than the facts gets.

- The version cheat sheet lists the 4.8 names a project written against newer docs will reach for: `Trail3D`, `TabBar.tab_sizing`, `Label.resize_font_to_fit`, `FuzzySearch`, `VisualShaderGroup`, `TextureStreaming`, `SpinBox.format` and `Control.add_theme_sound_override`.
- It also lists what 4.8 deprecated but still accepts: `SpinBox.prefix` and `SpinBox.suffix` (use `format`), `EditorPlugin._has_main_screen` and `EditorInterface.get_editor_main_screen` (main screens are docks now), `XRInterface.get_projection_for_view` and `AESContext.get_iv_state`. V012 reports any of them as an advisory, as before.
- 4.8 brings no GDScript syntax change, so `SYNTAX_SINCE` and the T-family rules stay as they were; the upgrade guide's breaking changes are editor and LSP stubs.
- `godot3-renames.md` and `godot3-to-4.md` were regenerated against the 4.8 class reference. `ResourceFormatLoader.get_resource_type()` left the rename table because Godot 4.8 has a real `get_resource_type()`.
- `docs/phase0.md` now uses 4.9 as its example of a project newer than the facts.
- The cheat sheet also has an "Upgrading to Godot 4.8" section for the breaking and behaviour changes a name lookup cannot see, each checked against the facts: `AnimationNodeBlendSpace2D.triangles` is no longer saved or read (rebuild with `add_triangle()`), the `Image.compress()` and `Image.compress_from_channels()` argument formerly called `astc_format` is now `profile` (positional calls are unchanged), `DisplayServer.orientation_changed` now carries a sensor orientation instead of an int, `ScriptEditor` now extends `EditorDock` instead of `PanelContainer`, `ClassDB.can_instantiate()` no longer counts global class scripts, `Node3D._enter_world()`/`_exit_world()` are gone in favour of the `NOTIFICATION_ENTER_WORLD`/`NOTIFICATION_EXIT_WORLD` notifications, and the `ui_toggle_fullscreen` shortcut now toggles fullscreen by default.
- Measured on a real 4.8 engine: `facts/runtime.json` was re-probed on all five builds, the class lists agree except for `VisionOSXRInterface` (the visionOS build alone registers it) and `ShaderGraph` (an internal class the reference does not document), and the engine tests pass (89 of 89).

### Scan

- 67 rules in 17 families. The new `X` family is about what a store checks before it sells the build, and `W006` joins it from the editor side.
- `X011` reports an export preset with Embed PCK or Encrypt on, which packs the game into one executable and hides the data from the store's own patching. Reads `export_presets.cfg` and points at the option's line.
- `X012` reports `auto_accept_quit` set to false when no script in the project handles `NOTIFICATION_WM_CLOSE_REQUEST`, which leaves the close button doing nothing.
- `X013` reports a save written outside `user://`: an absolute path, or one built from `OS.get_executable_path()`. A store's cloud service uploads the `user://` folder, and on macOS, Linux and Windows the install folder is not writable anyway.
- `X014` reports `OS.shell_open` to another store or payment page: itch.io, Patreon, PayPal, Gumroad and the rest. Steam requires its own wallet for purchases and forbids links to other stores.
- `X015` reports a branch under `OS.is_debug_build()` or `OS.has_feature("debug")` that does real work, because the release build takes the other path. A branch that only prints stays quiet.
- `W006` reports an editor class (`EditorInterface`, `EditorPlugin`, `EditorSettings` and the rest) named in a script that ships. It stays quiet in a `@tool` script and under an `Engine.is_editor_hint()` guard.
- `references/domains/export-platforms.md` has a table from each store question to the rule that answers it, plus the checks nothing scans for: a preset per platform the store page lists, and a signed 64-bit macOS build.
- The review checklist has a tenth question for a game headed to a store.

## 0.1.0 - 2026-12-03

The first version. There is no npm package and no plugin listing; get it from this repository or from the GitHub release, which also carries the packaged skill.

### Scan

- 61 rules in 15 families look for the mistakes AI assistants make in Godot 4 code, scenes, resources, shaders and `project.godot`. 36 of them report errors, 20 warnings and 5 advice. Each finding says why it breaks and what to write instead.
- `unslop rules --all` also lists 222 catalogued mistakes that do not scan yet. Each has a status: planned, covered by another rule, for the review checklist, or for the engine to tell.
- Names, signatures and the version a name appeared in come from the Godot source at 26 stable versions, 4.0 to 4.7.2. A project that names a newer Godot gets advice that says the facts end at 4.7.2.
- A `.unslop.toml` file sets the rules to skip, the paths to leave out and the minimum confidence. A comment `# unslop:ignore ID` silences one line, and a scan lists the comments that silence nothing.
- A scan of 10,176 scripts takes 10 to 19 seconds on a busy 10-core laptop.
- `D002` also finds `velocity *= delta` and `velocity = Vector2(x * delta, y)` before `move_and_slide()`. A damping factor such as `velocity *= 1.0 - friction * delta` stays quiet.
- `R005` names the function the script already has. A scene that connects `_on_start_button_pressed` to a script with `_on_start_pressed` now says to point the connection there, and `--tier review` makes that edit. A name only a few letters off is a hint with no patch, because it may be another handler. A handler that another line already connects to the same signal gets the advice to remove the duplicate connection.
- `V002` no longer teaches `await get_tree().timeout`, a signal the scene tree does not have. `yield(get_tree(), "idle_frame")` becomes `await get_tree().process_frame`, and `yield(get_tree(), "timeout")` stays an error whose fix line asks which wait you meant: one frame, or a time with `create_timer`.
- `D002` takes out the whole line when removing `* delta` would leave `velocity = velocity`. `D004` claims a line such as `position.x += 2` in a body and `D001` stays quiet there, so one line no longer gets two repairs that contradict each other. `D004` also reads a script that still extends `KinematicBody2D`.
- `P005` reports a `project.godot` that Godot cannot read: a merge-conflict marker, a section or value that never closes, a line that is neither `[section]` nor `key=value`, or a NUL character (a file saved as UTF-16). The header then says that the file names no version, and `P003` and `R002`, which judge the code by what the file holds, stay out until it is fixed.
- A merge conflict over `config_version` itself no longer reads as a Godot 3 project. A file Godot refuses does not decide the version call: the header says the file cannot be read, and `check` loads the project in the engine instead of refusing it as Godot 3.
- A `project.godot` Godot refuses supplies no version at all: the `config/features` on one side of a merge conflict is not the project's version, so the header says the file cannot be read and the newest facts are used, and `version --json` reports no `config_version` from it.
- A scene that ends before its first `[node]` line is one `F001` finding ("no root node"), not silence.
- Running `scan` or `fix` in the unslop-godot repository itself, or in any folder inside it, refuses and names a real project instead: a loose scan there reported hundreds of findings about the tool's own fixtures, and a fix from `tests/` edited them before this was caught.
- A scene cut off in the middle of a node line, or with a second root, gets one `F001` finding that names the line. A node the tool cannot place stays out of the tree, so no rule reads half of it and no message shows `[object Object]`.
- A scan names the symbolic links it did not follow when they lead to a script, scene, shader or folder outside the project (`stats.symlinks` in `--json`). A link to code inside the project is read by its real path.

### Reading the output

- A scan prints a short reason once per rule. The measurements behind it and the limits of the rule are in `explain <ID>`, and `--json` has them as `detail`. A rule's reason is at most 480 characters, and a test holds every rule to that.
- On a terminal, long text wraps under its first word. In a pipe or a file each text stays on one line, unless `--width <n>` asks for wrapping.
- A mistyped command gets one line that names the nearest command, and `--help` opens with examples.
- A command refuses what it used to ignore, with one line that says what to use. It refuses a rule ID that matches no rule and a `--files` name that is no file. It refuses a path that is not there and a word the command does not take.
- In a folder with no project, a scan reads at most 20,000 directory entries, nearest the top first, and says when it stopped. `UNSLOP_LOOSE_LIMIT` changes the number. Before, `scan` in a big folder such as `/tmp` ran for minutes without a word.
- Run bare outside a project, the tool says where it looked and which projects are below. It lists the commands and exits with 2, as `scan` does. The full help is one flag away.
- `<command> --help` (or `help <command>`) shows that command's usage, the options it takes and the exit codes it can end with. Every option a command takes is in the help, and a test fails when one is missing or when a row names a command that refuses it.
- `fix` says why it refused before anything else, and prints no diff of a change it did not make.
- A folder that is not a project but holds Godot projects is no longer scanned as loose files. With nothing else in it, the scan names the projects and the command that scans one. With loose files next to them, it scans those and lists the projects it left out.
- `lookup` offers the nearest member, function or class for a name that does not exist.
- `lookup` for a Godot newer than the facts answers for the newest version the facts cover (`answered_for` in `--json`) and says that the newer Godot may have added a name the facts lack. The header says whether the version is newer or older than the facts.
- A scan of a project with C# or GDExtension files of its own says that a clean scan covers less. `--json` counts them in `stats.csharp` and `stats.gdextension`.
- The first `scan`, `check` or `probe` that writes `.unslop/state.json` into a project says so once on standard error. `UNSLOP_NO_STATE=1` stops the file and the line.
- `backup` and `restore` take the project from `--project`, as every other command does, and the restore line that `backup` prints names the project.
- The next-step and undo commands that `scan`, `fix`, `check`, `probe` and `report` print name the folder you gave them and the options that narrow them (`--godot`, `--files`, `--only`, `--rules`, `--skip`). Typed from another folder, they act on the same files. Run inside the project, they stay bare.
- The closing sentences "need a look first" and "need you to decide" count only the findings that show a fix line. A line of advice has none.
- A scan of more than 30 lines opens with its totals, one line for each kind of fix and the next command, so the first screen says what the rest holds. The closing sentences name the same labels (`[auto]`, `[review]`, `[manual]`). `--width` wraps the evidence line and the summary too.
- A value option with no value (`--godot` as the last word, or `--only --json`) is refused with one line. It used to run with the value `true`. `restore` says which stamp is missing, or that there are no backups, instead of printing a file error.
- `rules` has a header row and says what the fix column means. `explain` says when the fix it shows is a lighter tier than its rule, and shows no `#! godot` line from a test fixture.
- A scan names the scripts the parser could not read in full, and the report says so in "How this was checked" (`stats.unreadable` in `--json`). A clean scan over a torn script no longer reads as a clean project. A script in Godot 3 syntax counts, because Godot 4 cannot read it either.
- A string with one quote runs over a line end to its closing quote, as in the engine. Before, such a valid string read as a syntax error. One that is never closed ends with its line, and the scan names the script.
- `explain` takes the script's line from a message whose second `at:` line names it, when the first is the engine's own.
- One word says what `fix` does with a finding: `auto`, `review` or `manual` (`kind` in `--json`). The head of a sheet, its footer, `fix --dry-run`, `report` and `--json` count it the same way, and the rows of the head add up to the total. The line "Of these, 10 are (likely) and 2 are (context)" counts the marked ones apart, and the head says to start with the errors.
- `fix --dry-run --tier review` checks each file again, as the real run does, and says which file it would put back instead of counting it. When a second look after the fixes finds more, both say "at least" and name the extra ones.
- Confidence has one vocabulary in the sheet, the report, `--json`, `SKILL.md` and the MCP schema: `high` (no mark), `medium` (`(likely)`), `context` (`(context)`) and `judgment` (an advisory). A report line carries the mark, and the report says "the tool read the code; no Godot ran it" when no engine ran.
- Printed commands use the name this copy was started with: `unslop-godot ...` when the package is installed, `node <path>/unslop.mjs ...` from a clone, with quotes when the path has a space. `explain`, `lookup`, `facts`, `rules`, the decoder and `--help` follow, and the help says what stands for the name in its examples.
- `--width` also cuts a call chain after a dot or a bracket, and a single word wider than the row. A command stays whole, so it still copies. `facts` prints the source commit of each version only in `--json`. `doctor` and `version` name a pre-release binary the same way (`4.8-rc1 (pre-release)`).
- A control character in a scanned file is shown by name in a finding: `␛` for escape, `␀` for NUL, `<U+202E>` for a right-to-left override. On a terminal, a script cannot write the clipboard or clear the screen with `ESC` codes, and the colours the tool paints itself still work. Into a pipe, a diff keeps the bytes of the file.
- The column of a finding on line 1 does not count a byte order mark: a script saved with one and without one gives the same column.
- When `fix` leaves no errors in a project that holds a script the parser could not read, the closing line says so and names the script (`unreadable` in `fix --json`). It no longer says "No errors left in the scan" over a script the scan could not read.

### Fix

- 12 rules have a fix that is safe on its own, and `fix` applies it. 33 more need a look: `--tier review` applies them and prints the diff of each.
- `fix` refuses to write when git has uncommitted changes and no backup exists, and says that `--allow-dirty` writes with no way back. It never writes to `addons/`, `.godot/`, `*.import`, `*.uid` or `project.godot`.
- `fix` names the errors it uncovered. Renaming a base class makes members visible that the old class hid, so a redeclared `velocity` shows up only after the rename. `--json` lists them as `uncovered`.
- `report` lists the safe fixes that `fix` has not made apart from what needs you, puts errors before warnings, names the severity of each line and says in words what its verification level means. It prints Markdown to paste. A report ends the session unless you add `--keep`, and says so on standard error.
- `fix` at the safe tier says how many more fixes wait for `--tier review` and prints the command that previews them. The undo line for a clean git tree names the files the fix changed, not the whole tree.
- It checks each file after it writes, and puts the bytes back when the file got worse. A second run changes nothing.
- `backup` and `restore` copy the files a fix may change and put them back.
- `fix` leaves a read-only file as it is and says so. A line it adds to a file with Windows line endings has Windows line endings.

### Engine check and probe

- `check` has a real Godot load every script and scene, on a copy of the project, and ties each engine message to a rule. It runs headless with dummy audio and OpenXR off, under a time limit, in a home folder of its own.
- A run that crashes stops every later engine run in the same process. On macOS a crashed launch makes the next launch of any Godot show a dialog, so the tool never retries.
- Stop `check` or `probe` with Ctrl-C, a closed terminal or `kill`, and the engine stops too. The tool removes the copy of the project and each run's home folder. A stopped `check` used to leave a full copy of the project, with its `override.cfg`, in the temp folder. A test stops `check` with SIGTERM, SIGINT and SIGHUP, then looks at the temp folder, the project's files and the engine's processes.
- `probe` plays a scene at two frame rates and two physics tick rates, with scripted input. It lists the nodes that ended up somewhere else and the rule that likely explains each.
- A table of 26 engine messages says which rule each belongs to and where the five engines word it differently. Godot 4.4 and 4.6 name an indentation fault on an earlier line, and `check` still ties it to the finding.
- Opt-in tests run the demo, the probe lab, the message table, the class comparison and the messages of a running game. They ran on Godot 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8-rc1, and all 88 pass on each.
- A Godot path that is named, with `--binary` or in `UNSLOP_GODOT`/`GODOT_BIN`, but is not a file is named as one by `version`, `doctor`, `check` and `probe`, instead of being passed over in silence or answered as if nothing had been named. `version --json` lists such paths under `skipped`.

### What Godot printed

- `explain "<message>"`, `explain --log <file>` and `explain -` read text from Godot and say what each message means, what usually causes it and what to change. The text can be one message or a whole log, from the terminal, the editor's debugger or the Output panel.
- It knows 61 kinds of message. It groups repeats and says which message follows from another. It names the scan rules that find the same mistake in code. With a project, it shows the line of code a message names. It reads the scripts too: it offers the closest name a script declares, finds a class by its `class_name`, and says where a missing file may be.
- It checks a function or property a message names against the facts of the project's version. It says when the name is a Godot 3 name, newer than the project, or in no version.
- Five engines (4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8-rc1) printed what 116 small scripts do wrong. [`docs/runtime-messages.md`](docs/runtime-messages.md) lists the messages and where the engines word them differently, and a test decodes all of them. One kind comes from the engine's source and no run has shown it.
- `unslop_explain` takes `message` as well as `rule`. It takes no file name, so a model cannot ask the server to read a file.

### Agents

- `SKILL.md` and the scripts in `skills/unslop-godot/` form a skill for any agent that reads skills. The repository is also a Claude Code and Cursor plugin.
- `init` sets a project up: settings, session and post-edit hooks for Claude Code and Cursor, a copy of the skill and, with `--mcp`, the MCP server. A second run changes nothing.
- `mcp` serves eight tools over the Model Context Protocol: version, scan, fix, check, probe, lookup, explain and report. Only version, lookup and explain are marked read-only. Scan, check and probe leave the code alone but write `.unslop/state.json`, and their descriptions say so.
- `report` lists the fixes it made, what needs a person and how it checked each one.
- A copy of the `skills/unslop-godot/` folder on its own says which version it is: the number comes from `SKILL.md`, which every way of installing the skill puts beside the scripts.
- Every command that reports takes `--json`. [`docs/json.md`](docs/json.md) lists each field, and a test holds that list to what the commands print.
- A mistyped option stops the run and names the nearest real one.
- `SKILL.md` covers a user who only says what the game does ("the player falls through the floor") and points to the note for each symptom. A missing input action (R002) is the one thing an agent may write into `project.godot`. `references/domains/input.md` has the lines and the key codes, and a test holds the codes to the class reference.
- `scan --files` lists the findings in the files it names. A rule that reads the whole project, such as the main scene or the connections of a scene, used to add a finding in another file to `scan --files player.gd`, so "1 script" came with three files and the counts did not match `fix --files`. The post-edit hook still names such a finding, on one line below its own list.
- The post-edit hook lists the problems in the files the edit touched, with their folders and one `explain` command for all the rules. What is open elsewhere is one line below it, "Also open, not from this edit". The session card gives the `--files` form for a project that is not in git.
- `SKILL.md` labels each block: run in order, or pick one. It shows `--files` paths from the project folder, puts `--backup` on the first `fix`, names the skill folder in each reference path and runs `probe` only under its condition.
- The MCP server refuses an argument a tool does not take (`path` instead of `project`) before it runs anything. `unslop_fix` carries the destructive hint, and when it wrote files its first line names the project it changed. `unslop_scan` takes `short`, and a sheet over 40,000 characters arrives as the counts and one line for each finding, with the way to ask for the detail. A text answer that prints shell commands ends with a line that turns them into tool calls.

### Maintenance

- A GitHub Action (`action.yml`) runs the scan on a pull request and annotates each error.
- A weekly workflow looks for a new stable Godot tag, rebuilds the facts and opens a pull request. It merges nothing.
- The test suite runs about 1,500 tests with no dependency to install.
- [`verify/`](verify/) holds 23 properties: of `fix` (it writes no forbidden path and no byte outside a fix, puts back a file whose check fails, changes nothing the second time and leaves nothing in the temp folder) and of the search for a Godot binary (a named path that cannot be used is reported and never picked). Five programs check them, and each check has a run that fails on a planted defect. `100x verify run` checks them again, `npm test` runs the programs, and section 5 of [`docs/proofs.md`](docs/proofs.md) has the numbers, the survivors and what they do not show.

### Evaluation

- [`evals/`](evals/PROTOCOL.md) holds four broken Godot projects with 43 planted defects, a reference solution for each, and the rules for scoring a fix with the real engine. The protocol was committed before any run. `tools/bakeoff.mjs` stages the runs and scores them.
- `tools/routing.mjs` scores whether a model picks the skill from its description, alone with 8 other skills and among 301. [`evals/triggers.json`](evals/triggers.json) holds 50 messages used to tune the description and two sets of 40 written by a helper that never saw it. The first of the two became a tuning set when I read its misses.

### Known limits

The README and [`docs/proofs.md`](docs/proofs.md) list them. The tool does not read C# and does not port Godot 3 projects. It has only run on macOS, and the GitHub workflows and the Action have never run on GitHub. Nothing measures how often a weak model makes each mistake.
