# slop-arena

A small top-down arena shooter for Godot 4.2 with 64 mistakes in it. They are the kind a weak model makes when it knows Godot 3 better than Godot 4, or has not read the docs. A name that does not exist. A `* delta` too many. A click that never arrives. A scene that points at a file that is not there.

No model wrote this project. The mistakes are hand-written, in the shapes AI assistants give them, so the demo is the same on every run. The 64 come from 55 rules in 15 families. [`expected.json`](expected.json) lists each one with its file and line, says what is wrong, and says what becomes of it.

The pictures, sounds and music are real ([`assets/CREDITS.md`](assets/CREDITS.md)). The game is not good, and it does not need to be.

Everything below runs from the root of this repository. The output comes from real runs on Godot 4.2.2, the version the project says it is for, and the times come from one machine.

## Scan

`scan` reads files and starts no program. It keeps a note of the run in `.unslop/state.json` (git ignores it), so `report` can say later what a fix changed. `UNSLOP_NO_STATE=1` stops that.

```sh
node skills/unslop-godot/scripts/unslop.mjs scan examples/slop-arena
```

A scan this long opens with the totals and a line for each kind of fix, before the first finding:

```
Checking against Godot 4.2 (from project.godot).

64 findings (39 errors, 21 warnings, 4 advisories) in 16 scripts, 21 scenes and 1 shader.
  18  fix [auto]    `fix` makes these on its own, and each is safe
  17  fix [review]  `fix --tier review` makes these. They change what the code does: read each diff
  25  fix [manual]  no patch: you make the change, and the fix line says how
   4  advisories    notes with no fix, listed last
Of these, 10 are (likely) and 2 are (context): a lead to read, not a verdict.
Start with the errors: they break the game, and some stop a script from loading at all. Warnings and advisories can wait.
To see the safe fixes as a diff before they are made: node skills/unslop-godot/scripts/unslop.mjs fix --dry-run examples/slop-arena
```

The four rows add up to the 64: each finding is in one of them.

Each finding has its line, the fix and why it breaks. This is one of the 64, as it prints:

```
scripts/bullet.gd
  22:20   error   R001  `disabled` is changed inside `_on_body_entered`, which runs while physics is flushing queries. Godot rejects the change.
           $CollisionShape2D.disabled = true
           fix [review] Use set_deferred("disabled", true).
           why: These handlers run while the physics server is flushing queries. Godot refuses the change ('Function blocked during in/out signal. Use set_deferred("monitoring", true/false).') and the property keeps its old value. set_deferred() applies it after the flush.
```

The sheet ends with the totals for the whole project and says what to do next:

```
unslop-godot · 16 scripts · 21 scenes · 1 shader · 64 findings (39 errors, 21 warnings, 4 advisories) · 448 ms
18 fixes [auto] are safe to apply on their own. node skills/unslop-godot/scripts/unslop.mjs fix --dry-run examples/slop-arena previews the change.
17 more [review] are made by fix --tier review, and change what the code does. node skills/unslop-godot/scripts/unslop.mjs fix --dry-run --tier review examples/slop-arena shows them first.
25 [manual] have no patch: the fix line says how to make the change yourself.
```

Add `--short` for one line per finding. The scan finds every item in `expected.json`, on the line it gives, and nothing else. [`tests/demo.test.mjs`](../../tests/demo.test.mjs) checks that on every run of the test suite.

## Ask a real Godot

`check` has Godot load every script and scene on a copy of the project, so your files stay as they are. It needs a Godot 4 binary. `node skills/unslop-godot/scripts/unslop.mjs doctor` shows which one it found.

```sh
node skills/unslop-godot/scripts/unslop.mjs check examples/slop-arena
```

```
Godot 4.2.2 loaded the 16 scripts and 21 scenes from a copy of the project. Your files were not touched.

Engine errors (15)
  scenes/main.tscn         Shader compilation failed. [V007: the scan reports it too]
  scenes/skeleton.tscn     Attempt to open script 'res://scripts/shop_keeper.gd' resulted in error 'File not found'. [F002: the scan reports it too]
  scenes/skeleton.tscn     Failed loading resource: res://scripts/shop_keeper.gd. Make sure resources have been imported by opening the project in the editor at least once. [F002: the scan reports it too]
  scenes/skeleton.tscn     res://scenes/shop.tscn:13 - Parse Error: [ext_resource] referenced non-existent resource at: res://scripts/shop_keeper.gd [F002: the scan reports it too]
  scenes/skeleton.tscn     Shader compilation failed. [V007: the scan reports it too]
  scripts/effect.gd:12     Function "QueueFree()" not found in base self. [A005: the scan reports it too]
  scripts/game_over.gd:9   Used space character for indentation instead of tab as used before in the file. [T013: the scan reports it too]
  scripts/game_state.gd:8  Expected closing "]" after collection type. [V020: the scan reports it too]
  scripts/hud.gd:4         Unrecognized annotation: "@export_slider". [A007: the scan reports it too]
  scripts/main.gd:25       Expected closing ")" after call arguments. [A003: the scan reports it too]
  scripts/pause_menu.gd:7  The method "show()" overrides a method from native class "CanvasLayer". This won't be called by the engine and may not work as expected. (Warning treated as error.) [T019: the scan reports it too]
  scripts/player.gd:10     "@onready" will set the default value after "@export" takes effect and will override it. (Warning treated as error.) [T004: the scan reports it too]
  …and 3 more (--json lists all)

The scan found 28 errors
  The engine did not mention these. That is expected for a member that does not exist on a typed
  object, a wrong API for this version, or a bad path: the engine finds them only when the line
  runs.
  scenes/game_over.tscn:69 R005  The scene connects `pressed` of `Panel/Buttons/RetryButton` to `_on_retry_pressed`, but `scripts/game_over.gd` has no function with that name. It has `_on_retry_button_pressed`.
  scenes/shop.tscn:3       F002  `res://scripts/shop_keeper.gd` does not exist.
  scenes/torch.tscn:11     F001  `Flame` says its parent is `Stand/Top`, but the scene has no node at that path.
  scripts/audio_manager.gd:9 V010  `AudioStreamPlayer.volume_linear` was added in Godot 4.4; this project targets 4.2.
  scripts/bullet.gd:22     R001  `disabled` is changed inside `_on_body_entered`, which runs while physics is flushing queries. Godot rejects the change.
  …and 23 more

Set aside: 2 engine messages. Game is an autoload, and the check does not start autoloads (and similar).
unslop-godot check · Godot 4.2.2 · 15 errors · 13493 ms
```

Godot printed 15 errors, and the scan already explains each of them. In the other direction the scan has 28 errors Godot did not mention, because they only fail when the line runs. Neither check replaces the other. (`Set aside` is what the check drops on purpose: it does not start autoloads, so Godot cannot know their names. Those are not mistakes in the project.)

## Fix, on a copy

Copy the demo out of this repository first, so the demo itself stays as it is. A folder that git does not track has nothing to undo a fix, so `fix` writes nothing there unless you add `--backup`.

```sh
cp -R examples/slop-arena /tmp/slop-arena
node skills/unslop-godot/scripts/unslop.mjs fix /tmp/slop-arena --tier review --backup
```

By default `fix` makes only the 18 fixes that are safe on their own. `--tier review` adds the ones that need a look, and prints the diff of each. The run ends with this summary of what it changed:

```
Fixed 36 findings in 16 files.
Undo: `node skills/unslop-godot/scripts/unslop.mjs restore 2026-12-02T00-54-54-251Z /tmp/slop-arena`.
1 of these fixes was not in the scan: an earlier fix made it visible (T009 at scripts/spider.gd:10).
14 errors still to fix. Run node skills/unslop-godot/scripts/unslop.mjs scan /tmp/slop-arena to see them.
```

That is 36 findings and the list has 35 to fix. Nobody planted the extra one, and the third line names it: once `V001` turns the spider into a `CharacterBody2D`, its own `var velocity` hides the one the class already has. The fixer finds that on its second pass and removes the line. `restore` puts every file back the way it was before the fix.

### What is left for you

14 errors are left. Each needs a person: a name to pick, a node that is not there, an action nobody made. `manual-steps.mjs` makes the 14 edits, so you can see the result without typing them:

```sh
node examples/slop-arena/manual-steps.mjs /tmp/slop-arena
```

| Rule | Where | The edit |
| --- | --- | --- |
| P003 | `project.godot` | The main scene is `scenes/main.tscn`. |
| R002 | `scripts/player.gd:39` | Add the `shoot` action to the input map. |
| F002 | `scenes/shop.tscn:3` | Drop the script that is not in the project. |
| F001 | `scenes/torch.tscn:11` | Hang the flame on `Stand`. |
| V010 | `scripts/audio_manager.gd:9` | `volume_db = linear_to_db(0.8)`, which 4.2 has. |
| A007 | `scripts/hud.gd:4` | `@export_range(0, 5)`. |
| R003 | `scripts/hud.gd:8` | `$ScoreLabel`, the name in the scene. |
| A003 | `scripts/main.gd:25` | `"Wave %d" % wave`. |
| A002 | `scripts/main.gd:40` | `randf_range(0.6, 1.2)`. |
| V013 | `scripts/main.gd:50` | `get_window().mode`, for both findings on the line. |
| T019 | `scripts/pause_menu.gd:7` | Rename `show()` to `open_menu()`. |
| R012 | `scripts/player.gd:55` | Preload a sound that exists. |
| T027 | `scripts/timer.gd:2` | Call the class `RoundTimer`. |

(`V013` is two findings and one edit. `F002` is one finding and two edits.)

Run `check` on the copy again to see what the engine says now:

```sh
node skills/unslop-godot/scripts/unslop.mjs check /tmp/slop-arena
```

```
Godot 4.2.2 loaded the 16 scripts and 21 scenes from a copy of the project. Your files were not touched.

Set aside: 6 engine messages. Game is an autoload, and the check does not start autoloads (and similar).
unslop-godot check · Godot 4.2.2 · no errors · 13550 ms
```

### What the tool leaves alone

The scan still reports 15 findings in the copy: 11 warnings and 4 advisories. Each is a decision about how the game should feel or how to build its parts, or a note that the tool never acts on, and a tool that guessed would change the game.

| Rule | Where | Why it is yours |
| --- | --- | --- |
| Y002 | `scenes/crate.tscn:18` | Which of the picture and the shape is the right size is a decision about the art. |
| U001 | `scenes/hud.tscn:6` | An advisory is a note, and the tool changes nothing for a note. The edit is one line: Mouse > Filter set to Ignore. |
| V008 | `scenes/spider.tscn:12` | An advisory is a note, and the tool changes nothing for a note. Godot 4 loads the scene as it is; the type is yours to change in the Scene dock. |
| G016 | `scripts/audio_manager.gd:14` | Several players, or a pool of them, is a design change. |
| D006 | `scripts/coin.gd:13` | Which gravity the hop should have is a decision about how it feels. |
| G021 | `scripts/coin.gd:20` | Letting the sound finish before freeing the coin changes how the coin ends. |
| N001 | `scripts/enemy.gd:25` | Asking later, or on a timer, changes when the enemy starts to move. |
| D004 | `scripts/enemy.gd:38` | Moving the knockback through `velocity` changes how it feels. |
| K001 | `scripts/enemy.gd:47` | One material for each enemy is a decision about how to build the scene. |
| S003 | `scripts/hud.gd:14` | Handing the HUD its player is a design choice. |
| D005 | `scripts/main.gd:35` | A Timer node instead of a counter changes how the code spawns the waves. |
| L010 | `scripts/main.gd:45` | You decide which node keeps running while the game pauses. |
| S004 | `scripts/player.gd:33` | A signal instead of a check every frame changes how two parts talk. |
| Y001 | `scripts/player.gd:52` | Which layers the bullet should hit is a decision. |
| K009 | `scripts/save_system.gd:13` | How the save file stores a position is a decision. |

`scan` on the copy exits 0: no errors, so a check that fails on errors passes.

## Play it at two frame rates

Some mistakes show only in motion. `probe` plays a scene twice at 30 and 144 frames per second, and twice at 30 and 120 physics ticks, and compares where each node ends up. The demo has a scene made for it, `patrol.tscn`: a bat that flies back and forth and a camera that follows it.

```sh
node skills/unslop-godot/scripts/unslop.mjs probe examples/slop-arena --scene res://scenes/patrol.tscn
```

```
Played res://scenes/patrol.tscn in Godot 4.2.2 for 3 s of game time, holding move_right from 0 to 2 s.
Every node followed was compared at 30 fps and 144 fps, and at 30 ticks/s and 120 ticks/s, at the same moments of game time.

FAIL  Patrol/Camera  scripts/camera_follow.gd
      frame rate (30 fps against 144 fps): covers 162 and 845 px; 683 px apart at 3 s, 80% of the
      distance
      likely cause: scripts/camera_follow.gd:10 D003 `0.1` is a fixed weight applied once per frame,
      so it runs faster at higher frame rates.
FAIL  Patrol/Bat  scripts/bat.gd
      frame rate (30 fps against 144 fps): covers 180 and 856 px; 676 px apart at 3 s, 78% of the
      distance
      likely cause: scripts/bat.gd:18 D001 `position.x` changes by a fixed amount every frame, so it
      runs faster at higher frame rates.
      likely cause: scripts/bat.gd:23 D001 `position.x` changes by a fixed amount every frame, so it
      runs faster at higher frame rates.

A run repeated with the same settings played the same way, so the differences come from the rates.
```

(The report goes on to the four errors the game printed while it ran: the `Dictionary[int, int]` that stops `game_state.gd` from loading, and `volume_linear`.) The same bat flies 180 px at 30 frames per second and 856 px at 144. On the fixed copy:

```sh
node skills/unslop-godot/scripts/unslop.mjs probe /tmp/slop-arena --scene res://scenes/patrol.tscn
```

```
AGREE  2 nodes: Bat, Camera  (largest difference 0%)

unslop-godot probe · 0 differ · 2 agree · 4 engine runs · 34 s
```

The main scene is not a good probe: its enemies follow a path, which differs a little between frame rates for reasons that are not mistakes.

## Run the checks on the demo itself

```sh
node --test tests/demo.test.mjs
UNSLOP_ENGINE_TESTS=1 node --test tests/demo.test.mjs
```

The first needs no Godot. It copies the demo and checks five things. The scan finds what `expected.json` lists. `fix` makes the repairs and the count it gives. The 14 edits leave 0 errors. A second run of `fix` changes nothing, and the README's numbers are the list's.

The second runs a real Godot as well, headless and with no sound, on copies only: 15 engine errors before, none after, and the probe verdicts above.

## What this does not show

- There is one screenshot, [`fixed-game.png`](fixed-game.png), taken from a windowed run of the fixed game. Every engine run in this project itself is headless, with no window and no sound, so nothing else could take one. The art is in [`assets/`](assets/).
- A real project does not have 64 mistakes in 16 scripts. The demo has every family at once so each rule has something to find. Other projects measure how the rules do on real code, not this one.
- The mistakes are mine. I modeled them on what assistants get wrong and did not collect them from a run. A scan that finds all of them has shown only that it finds these.
