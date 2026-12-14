---
name: unslop-godot
description: >-
  Find and fix the mistakes AI assistants make in Godot code, checked against the project's own Godot version. Use it when a Godot game does something wrong, with or without an error message
  or pasted code ("the player falls through the floor", "a button does nothing", "a sound plays twice", "it works in the editor but breaks when exported"); after an AI writes or edits
  GDScript, .tscn, .tres or .gdshader files; when asked to review, check or "unslop" Godot code; or on errors such as "Identifier not declared in the current scope", "Invalid call. Nonexistent
  function" and "Node not found". Catches Godot 3 code in Godot 4 projects, APIs newer than the project's version, methods that do not exist, `:=` on a value with no type, frame-rate and delta
  bugs, physics changes inside signal callbacks, input actions or node paths that are not there, and what a store's review rejects in a build. Applies the fixes that are safe and lists what
  needs a person. It repairs code. It does not write new features.
license: MIT
compatibility: Godot 4.0+ projects and GDScript. Needs Node.js 20 or later. A Godot binary is optional; with one, the skill checks scripts in the real engine.
metadata:
  version: "0.2.0"
  facts: "4.0-4.8"
allowed-tools: Read Grep Glob Bash(node ${CLAUDE_SKILL_DIR}/scripts/unslop.mjs *)
---

# unslop-godot

You repair Godot code that an AI wrote. You do not write new features, and you do not restyle code that works.

`unslop` below means `node <skill folder>/scripts/unslop.mjs`, where `<skill folder>` is the folder this file is in (Claude Code calls it `${CLAUDE_SKILL_DIR}`; quote the path if it has a space). Run it from the project folder, so a path starts there (`--files scripts/player.gd`). Add `--no-color` when you read the output.

## Do not trust your memory

What you remember of the Godot API mixes Godot 3, several Godot 4 versions and things that never existed. Before you say a name exists, or what replaced it, ask, for example:

```
unslop lookup move_and_slide
unslop lookup CharacterBody2D.up_direction --godot 4.2
```

It answers for the project's version, says since which version a name exists, and names the replacement of a removed one. Never write an invented name as a fix.

## 1. Pin the version

```
unslop version
```

The target is the version in `project.godot`, not the version of any binary on the machine; the output says whether the binaries it found match.

- Pasted code, no `project.godot`: ask once, "Which Godot version is this for?" Save the code under its real file name in a temporary folder, run every command from there and add the answer: `unslop scan --godot 4.3`. If nobody knows, leave `--godot` out: the newest version is used, and the output says so. Say it in your report too.
- Godot 3 project (`config_version=4`, which `unslop version` reports): `scan` still lists the Godot 3 names. Do not port the project unasked. Read `<skill folder>/references/godot3-to-4.md` and ask first. There is no engine check for Godot 3.

## 2. Scan

```
unslop scan                             # first, in full: the "before" that the report compares with
unslop scan --files scripts/player.gd,scripts/enemy.gd   # later: only the files you changed
```

`--files` takes comma-separated paths from the project folder, files never a folder: `--files scripts` is refused ("that is a folder. Name the files in it"), so list the files. `--changed` takes the files git says changed; outside git it exits 2. `--short` gives one line per finding, `--verbose` the reason, and `explain <ID>` a rule with an example.

Exit code 0 means no errors, 1 means errors, 2 means the tool failed and printed why: a mistyped option, a rule ID that matches no rule.

`--json` is for a program that parses it: read the text or the JSON, not both. It is one document: `findings` (each with `rule`, `path`, `line`, `severity` and `fix.tier`) and `counts`. The scan keeps its session in `.unslop/`, which ignores itself; `UNSLOP_NO_STATE=1` stops it.

A finding marked `(likely)` or `(context)` (`confidence` `medium` or `context` in JSON) is a lead, not a verdict: read the code before you act on it. `judgment` is an Advisory: an opinion about the design. Do not re-derive what the scanner decided or drop a finding without saying so.

## 3. Check in the engine

Only when `unslop version` says `engine check: available`.

```
unslop check            # first
unslop check --strict   # then, for typed code
```

`check` copies the project, has a real Godot load every script and scene of the copy, and prints what it said. `--strict` turns on the warnings that catch typed-code mistakes, and `--deep` also builds each scene. Anything the engine printed that the scan did not explain needs a look. When it is unavailable, write "engine check: unavailable" in the report.

Run `probe` only when the game is too fast, too slow or differs on another computer, and after a delta fix: `unslop probe`, or `unslop probe --scene res://level.tscn --actions move_right:0-2,jump:0.5`. It plays the main scene on a copy four times, at two frame rates and two physics tick rates, with a key held, and prints each node that ended up elsewhere with the likely rule. Exit code 1 means a node differs, 2 means it could not play. A node marked unclear (a physics simulation, the real clock) is not a fault.

## When Godot printed a message

The user pastes an error, or a log is in a file. Ask before you guess:

```
unslop explain "Invalid call. Nonexistent function 'instance' in base 'PackedScene'."
unslop explain --log <file>
```

Give it one message or a whole log. It says what each message means, what usually causes it, what to change and which scan rules find the same mistake in code. `--project` shows the line of code the message names.

A message that follows an earlier one says so: fix the first. Text it does not know comes back as "not recognised" with exit code 1. Say so, and do not invent a meaning.

## When the user only says what they see

"The player falls through the floor." "The button does nothing." There may be no error and no code. Do not guess from memory:

1. Run `unslop scan`, and `unslop check` when the engine check is available. A symptom often has a finding behind it. For a speed problem, see `probe` in section 3.
2. Read the note in `<skill folder>/references/domains/` for the symptom: `physics-movement.md` (falls through, floats, slides), `input.md` (a key does nothing), `ui.md` (a button does nothing), `signals.md` (happens twice, or a handler never fires), `scene-lifecycle.md` (a frozen menu, a node not found, state lost on reload), `gdscript-traps.md` (a name out of scope, a parse error), `audio.md`, `animation.md`, `graphics.md` (a jittery camera, a shader), `navigation.md` (a path that goes the wrong way), `tool-editor.md` (an `@export` the inspector does not show), `saving-files.md` (a save that loads back empty) and `export-platforms.md` (fine in the editor, broken when exported, or a build a store refused).
3. Say what you found and which check found it. When the scan is clean and no note fits, say so and ask for the script that owns the node, or the console output: a clean scan does not show the code is right.

## 4. Review what a scanner cannot see

The scan does not read C#, nodes the game makes while it runs, or names built in strings. When the code does those things, say that a clean scan covers less.

Read `<skill folder>/references/review-checklist.md` and apply it to the code the AI wrote or changed, not the rest, plus the matching note in `<skill folder>/references/domains/`. Check `<skill folder>/references/false-positives.md` before you flag anything: it lists correct code that looks wrong. What you find this way is judgment, so keep it advisory unless it is clearly a bug.

## 5. Fix

```
unslop fix --dry-run    # 1: shows the diff and changes nothing
unslop fix --backup     # 2: writes the auto fixes, with a copy to undo from
```

Fixes come in three tiers:

- auto: mechanical and behavior-preserving, like `KinematicBody2D` to `CharacterBody2D`. `unslop fix --backup` applies these.
- review: they change behavior (delta, `set_deferred`, signal connections). Make each one yourself, one finding at a time, with a one-line reason. Or run `unslop fix --tier review` when the user asked for that.
- manual: no patch, because the change is structural or ambiguous. Propose it and apply nothing until the user agrees. One exception is a missing input action (R002): add it under `[input]` in `project.godot` when the user named the key or it is plain (jump on Space), and name the key in the report. When it is a guess, ask. `<skill folder>/references/domains/input.md` has the lines.

`fix` refuses to write when git has uncommitted changes, or the folder is not in git, unless you give `--backup`: it copies the files first and prints the undo command. Never add `--allow-dirty`: it writes with no way back. It never touches `addons/`, `.godot/`, `*.import`, `*.uid` or `project.godot`, and neither should you, apart from that action. Make the smallest change and keep the user's style. If `fix` says it uncovered errors, fix those too.

## 6. Verify

```
unslop scan --files scripts/player.gd   # the files the fix changed
unslop check                            # when the engine check is available
```

Scan again for the files you changed, and check again. A fix that fails its own re-check goes back: `unslop restore --list` shows the backups and `unslop restore <stamp>` puts one back. The fixer already puts back a file that its fix made worse, and says so.

## 7. Report

```
unslop report
```

Paste it as it is and add at most two sentences. It lists the fixes, then what needs the user, then which check ran: engine-verified, statically-verified or unverified. Do not claim more than that check showed.

## Set up and troubleshoot

A message starting with `unslop-godot:` comes from an agent hook: problems the scan is sure about in the files you just edited. Fix them before you go on, and run `unslop explain <ID>` for the reason. Its "Also open, not from this edit" line is not yours: leave it unless asked.

To make the hooks run on their own, the user runs `unslop init`. It sets up hooks for Claude Code and Cursor, a Cursor rule and, for Codex, a block in `AGENTS.md`. `--mcp` adds the MCP server. `--copy` puts the skill inside the project.

When something does not work, run `unslop doctor`. It checks Node, the facts, Godot binaries, git and the hooks, and says what to do. `unslop facts` lists the Godot versions covered. `unslop mcp` serves all of this to a host with no shell.

## Never

- Never raise the project's Godot version, or write code that needs a newer one, without saying so.
- Never "fix" correct code to suit your taste. Style is out of scope unless asked.
- Never claim that something works without a re-check, and say which check it was.
- Never invent an API to replace a wrong one. Look it up.
- Never run the Godot editor, and never run the engine on the user's real project: `check` and `probe` work on a copy.

## References

Read only what the task needs. They are in `<skill folder>/references/`.

- `references/slop-catalog.md`: every rule, what it finds, why, the fix
- `references/version-cheatsheet.md`: which API needs which version
- `references/godot3-to-4.md`: Godot 3 code in a Godot 4 project, and what to write instead
- `references/godot3-renames.md`: the one-to-one renames. Search it, do not read it whole
- `references/review-checklist.md` and `references/false-positives.md`
- `references/engine-oracle.md`: how the engine check works and what it cannot see
- `references/no-shell-mode.md`: when you cannot run commands
- `references/domains/`: one note per area. Read the one that matches the code.
  - The language and the scene tree: `gdscript-traps.md`, `scene-lifecycle.md`, `signals.md`, `architecture.md`
  - Play: `physics-movement.md`, `input.md`, `ui.md`, `graphics.md`, `animation.md`, `audio.md`, `navigation.md`, `math-coordinates.md`
  - Data and networks: `resources-data.md`, `saving-files.md`, `multiplayer.md`, `threads-async.md`
  - The editor and the export: `tool-editor.md`, `export-platforms.md`, `performance.md`
