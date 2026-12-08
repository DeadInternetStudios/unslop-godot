# store-review

A small harbour game for Godot 4.2 with 12 mistakes in it. Each one is something a store's review sends a build back for, in the shape it reaches a real project: a build packed into one executable, a shop button that opens another store, a save folder next to the executable, an editor class in a script that ships.

Every mistake here is in the project, not on the store page. The review guide also asks for screenshots, capsule art, a price and a description, and no code check can see any of those. The rules only count the ones a project file can prove; [`docs/proofs.md`](../../docs/proofs.md) counts how many of the guide's checks have one.

No model wrote this project. The mistakes are hand-written, so the example is the same on every run. The 12 come from 8 rules in 4 families. [`expected.json`](expected.json) lists each one with its file and line, says what is wrong, and says what becomes of it.

Everything below runs from the root of this repository. The output comes from real runs on Godot 4.2.2, the version the project says it is for.

## Scan

`scan` reads files and starts no program.

```sh
node skills/unslop-godot/scripts/unslop.mjs scan examples/store-review
```

```
Checking against Godot 4.2 (from project.godot).

12 findings (3 errors, 7 warnings, 2 advisories) in 6 scripts and 5 scenes.
  1  fix [review]  `fix --tier review` makes these. They change what the code does: read each diff
  9  fix [manual]  no patch: you make the change, and the fix line says how
  2  advisories    notes with no fix, listed last
Of these, 2 are (likely): a lead to read, not a verdict.
Start with the errors: they break the game, and some stop a script from loading at all. Warnings and advisories can wait.
```

The four rows add up to the 12: each finding is in one of them.

The first finding is a preset, so it is reported against `export_presets.cfg` rather than a script:

```
export_presets.cfg
  16:1    warning X011  The `Windows Desktop` preset embeds the game data in the executable. Ship a plain .pck beside the executable: a store patches what you ship, and a packed or encrypted build makes every update a full download.
           binary_format/embed_pck=true
           fix [manual] In Project > Export, open `Windows Desktop` and turn off "Embed PCK" under Resources, then export again. That option is `binary_format/embed_pck` in export_presets.cfg, which the fixer does not rewrite.
```

## Fix

Only one of the 12 has a patch, because the rest are decisions about how the build is shipped. `--dry-run` shows it:

```sh
node skills/unslop-godot/scripts/unslop.mjs fix --dry-run --tier review examples/store-review
```

```
Review tier: at least 1 that changes what the code does. Read each diff before you keep it.
scripts/player.gd: K007 line 4
--- a/scripts/player.gd
+++ b/scripts/player.gd
@@ -2,5 +2,5 @@

 const SPEED := 220.0
-const SAVE_DIR := "res://saves"
+const SAVE_DIR := "user://saves"
```

After that one fix, `11 findings` are left and the errors are down to two: the editor class, and the class that does not exist.

## The hand edits

`expected.json` lists nine edits under `manual`. Run them on a copy, after the fix:

```sh
cp -R examples/store-review /tmp/store-review
node skills/unslop-godot/scripts/unslop.mjs fix /tmp/store-review --tier review
node examples/store-review/manual-steps.mjs /tmp/store-review
node skills/unslop-godot/scripts/unslop.mjs scan /tmp/store-review
```

The last scan prints `2 findings (2 advisories)` and no errors. Those two are the debug-build branches, and they are left alone on purpose: a debug overlay that only exists in a debug build is the point of the overlay.

## What the engine adds

`check` starts Godot on a copy of the project and reports what the engine says:

```sh
node skills/unslop-godot/scripts/unslop.mjs check examples/store-review
```

```
Engine errors (1)
  scripts/player.gd:20     Identifier "SaveGame" not declared in the current scope. [A001: the scan reports it too]
```

The engine catches the missing class because it loads every script. It does not catch the editor class or the `res://` save, because both only fail when the line runs. That is the shape of the two tools: the engine sees what it loads, the scan sees what the line says.

## What is left

`2 findings` after every edit above: the two `OS.is_debug_build()` branches in `scripts/level_builder.gd`. Whether the release build should play at the debug difficulty is a decision about the game, so the finding says so and stops.

Everything else in this folder is a real defect that a store would send back. That is why the rules exist.
