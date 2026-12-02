---
name: unslop-godot
description: >-
  Find and fix the mistakes AI assistants make in Godot code, checked against the project's own Godot version. Use it when a Godot game does something wrong, with or without an error message
  or pasted code ("the player falls through the floor", "a button does nothing", "a sound plays twice", "it works in the editor but breaks when exported"); after an AI writes or edits
  GDScript, .tscn, .tres or .gdshader files; when asked to review, check or "unslop" Godot code; or on errors such as "Identifier not declared in the current scope", "Invalid call. Nonexistent
  function" and "Node not found". Catches Godot 3 code in Godot 4 projects, APIs newer than the project's version, methods that do not exist, `:=` on a value with no type, frame-rate and delta
  bugs, physics changes inside signal callbacks, and input actions or node paths that are not there. Explains what a message from Godot means. Applies the fixes that are safe and lists what
  needs a person. It repairs code. It does not write new features.
license: MIT
compatibility: Godot 4.0+ projects and GDScript. Needs Node.js 20 or later. A Godot binary is optional; with one, the skill checks scripts in the real engine.
metadata:
  version: "0.1.0"
  facts: "4.0-4.7.2"
allowed-tools: Read Grep Glob Bash(node ${CLAUDE_SKILL_DIR}/scripts/unslop.mjs *)
---

# unslop-godot

You repair Godot code that an AI wrote. You do not write new features, and you do not restyle code that works.

`unslop` below means `node <skill folder>/scripts/unslop.mjs`, where `<skill folder>` is the folder this file is in (Claude Code calls it `${CLAUDE_SKILL_DIR}`). Run it from the project folder, or put the project path after the command. Add `--no-color` when you read the output.

## Do not trust your memory

What you remember of the Godot API mixes Godot 3, several Godot 4 versions and things that never existed. Before you say that a class, method, property, signal or annotation exists, or what replaced it, ask:

```
unslop lookup move_and_slide
unslop lookup CharacterBody2D.up_direction --godot 4.2
```

It answers for the project's version, says since which version a name exists, and names the replacement of a removed one. Never write an invented name as a fix.

## 1. Pin the version

```
unslop version
```

The target is the version in `project.godot`, not the version of any binary on the machine. The output lists the binaries it found and says whether they match.

- Pasted code, no `project.godot`: ask once, "Which Godot version is this for?" Save the code under its real file name in a temporary folder. Give every command that file and the answer: `unslop scan player.gd --godot 4.3`. If nobody knows, leave `--godot` out. The newest version is used and the output says so. Say it in your report too.
- Godot 3 project (`config_version=4`, which `unslop version` reports): `scan` still lists the Godot 3 names. Do not port the project unasked. Read `references/godot3-to-4.md` and ask first. There is no engine check for Godot 3.

## 2. Scan

```
unslop scan
unslop scan --files player.gd,enemy.gd
unslop scan --json
unslop explain V013
```

The first complete scan is the "before" that the report compares with. `--files` limits a scan to the files you changed or the user named, and `--changed` to the files git says changed since the last commit. `--verbose` gives the reason on every finding, and `explain <ID>` shows one rule with an example.

Exit code 0 means no errors, 1 means errors, 2 means the tool failed, and it prints one line saying why. A mistyped option is a failure: the line names the nearest real option. So is a rule ID that matches no rule.

`--json` prints one document: `findings` (each with `rule`, `path`, `line`, `severity`, `confidence`, `message` and `fix.tier`) and `counts`. The scan keeps its session in `.unslop/` inside the project, which ignores itself. `UNSLOP_NO_STATE=1` stops it.

A finding marked `(likely)` or `(unsure)` is a lead, not a verdict: read the code before you act on it. Do not re-derive what the scanner decided, and do not drop a finding without saying so.

## 3. Check in the engine

Only when `unslop version` says `engine check: available`.

```
unslop check
unslop check --strict
unslop probe
unslop probe --scene res://level.tscn --actions move_right:0-2,jump:0.5
```

`check` copies the project, has a real Godot load every script and scene of the copy, and prints what the engine said. No window opens and your files stay as they are. `--strict` turns on the warnings that catch typed-code mistakes, and `--deep` also builds each scene. Anything the engine printed that the scan did not explain needs a look. When the check is unavailable, write "engine check: unavailable" in the report. Never start Godot or its editor yourself.

`probe` plays the main scene on a copy for three seconds of game time, four times. Two runs use 30 and 144 frames per second, and two use 30 and 120 physics ticks per second, with a key held. It prints each node that ended up somewhere else, and the likely rule: a fixed amount added every frame, or `delta` in the wrong place.

Run it when the game is too fast, too slow or different on another computer, and after a delta fix. Exit code 1 means a node differs, 2 means it could not play. A node marked unclear (a physics simulation, the real clock) is not a fault. It sees only what the scripted keys reach in three seconds.

## When Godot printed a message

The user pastes an error, or the log of a run is in a file. Ask what it means before you guess:

```
unslop explain "Invalid call. Nonexistent function 'instance' in base 'PackedScene'."
unslop explain --log <file>
```

Give it one message or a whole log. It says what the message means, what usually causes it and what to change. It names the scan rules that find the same mistake in code. `--project` shows the line of code the message names, and the names the script declares.

A message that follows from an earlier one says so: fix the first. Text it does not know comes back as "not recognised" with exit code 1. Say so, and do not invent a meaning. It does not run the game.

## When the user only says what they see

"The player falls through the floor." "The button does nothing." There may be no error and no code in the message. Do not guess from memory:

1. Run `unslop scan`, and `unslop check` when the engine check is available. A symptom often has a finding behind it. Run `unslop probe` for a game that is too fast, too slow or different on another computer.
2. Read the note in `references/domains/` for the symptom: `physics-movement.md` (falls through, floats, slides), `input.md` and `ui.md` (a key or button does nothing), `signals.md` (happens twice or never), `scene-lifecycle.md` (a menu frozen by a pause, a scene change that does nothing), `audio.md`, `animation.md`, `saving-files.md` (a save does not load back) and `export-platforms.md` (fine in the editor, broken when exported).
3. Say what you found and which check found it. When the scan is clean and no note fits, say so and ask for the script that owns the node, or the console output. A clean scan does not show that the code is right.

## 4. Review what a scanner cannot see

The scan does not read C#, nodes the game makes while it runs, or names built in strings. When the code does those things, say that a clean scan covers less.

Read `references/review-checklist.md` and apply it to the code the AI wrote or changed, not to the rest. If the code is about physics, input, UI, saving, navigation or another area, read the matching note in `references/domains/`. Check `references/false-positives.md` before you flag anything. It lists correct code that looks wrong. What you find this way is judgment. Keep it advisory unless it is clearly a bug.

## 5. Fix

```
unslop fix --dry-run
unslop fix
```

`--dry-run` shows the diff and changes nothing. Fixes come in three tiers:

- auto: mechanical and behavior-preserving, like `KinematicBody2D` to `CharacterBody2D`. `unslop fix` applies these.
- review: they change behavior (delta, `set_deferred`, signal connections). Make each one yourself, one finding at a time, with a one-line reason. Or run `unslop fix --tier review` when the user asked for that.
- manual: structural or ambiguous. Propose them and apply nothing until the user agrees. One exception is a missing input action (R002): add it under `[input]` in `project.godot` when the user named the key or it is plain (jump on Space), and say which key in the report. When the key is a guess, ask. `references/domains/input.md` has the lines.

`fix` refuses to write when git has uncommitted changes and no backup exists. Run it again with `--backup`: it copies the files first and prints the undo command. Never add `--allow-dirty`: it writes with no way back. It never touches `addons/`, `.godot/`, `*.import`, `*.uid` or `project.godot`, and neither should you, apart from that action. Make the smallest change, keep the user's style, and never use an API that is newer than the target version. If `fix` says it uncovered errors, fix those too.

## 6. Verify

```
unslop scan --files player.gd
unslop check
```

Scan again for the files you changed, and check again if the engine check is available. A fix that fails its own re-check goes back: `unslop restore --list` shows the backups and `unslop restore <stamp>` puts one back. The fixer already puts back a file that its fix made worse, and says so.

## 7. Report

```
unslop report
```

Paste it as it is and add at most two sentences. It lists the fixes first, then what needs the user, then which check ran: engine-verified, statically-verified or unverified. Do not claim more than that check showed.

## Set up and troubleshoot

A message that starts with `unslop-godot:` comes from an agent hook. It lists problems the scan is sure about in a file you just edited. Fix them before you go on, and run `unslop explain <ID>` if you need the reason.

To make the hooks run on their own, the user runs `unslop init`. It sets up hooks for Claude Code and Cursor, a Cursor rule and, for Codex, a block in `AGENTS.md`. `--mcp` adds the MCP server. `--copy` puts the skill inside the project.

When something does not work, run `unslop doctor`. It checks Node, the facts, Godot binaries, git and the hooks, and says what to do. `unslop facts` lists the Godot versions covered. `unslop mcp` serves all of this to a host with no shell.

## Never

- Never raise the project's Godot version, or write code that needs a newer one, without saying so.
- Never "fix" correct code to suit your taste. Style is out of scope unless asked.
- Never claim that something works without a re-check, and say which check it was.
- Never invent an API to replace a wrong one. Look it up.
- Never run the Godot editor, and never run the engine on the user's real project: `check` and `probe` work on a copy.

## References

Read only what the task needs.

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
