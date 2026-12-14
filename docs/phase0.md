# Phase 0: what the class reference and the engine really do

The spec had a list of things marked [VERIFY]. This file settles each one against the real thing: the class reference at every stable tag, and a real Godot binary. Where the spec was wrong or too coarse, it says so.

You can run everything here again. The facts rows are `npm test`. The engine rows come from three kinds of run. The probes in `tools/probes/` are one (`node tools/run-probe.mjs <probe> --godot 4.2`). `tools/engine-agree.mjs`, `tools/engine-messages.mjs`, `tools/engine-classes.mjs` and `tools/runtime-messages.mjs` are another. The third is the tests that start an engine when `UNSLOP_ENGINE_TESTS` names one (`UNSLOP_ENGINE_TESTS=<binary> node --test tests/demo.test.mjs tests/probe.test.mjs tests/engine-messages.test.mjs tests/engine-classes.test.mjs tests/runtime-messages.test.mjs`).

Engine: Godot 4.8 official macOS build unless a row names another. Section 6 lists the other four builds and what ran on each.

## 1. The facts

| Question | Answer | Evidence |
|---|---|---|
| Does a generator that reads the real tags reproduce the spec's symbol counts? | Yes, to the symbol, for every minor from 4.0 to 4.8, and the deprecated counts too. | `tests/facts.test.mjs` |
| How many releases? | 27 stable tags, 4.0 to 4.8, patch releases included. | `facts/manifest.json` |
| How big? | 2.0 MB of JSON, 299 KB gzipped. The spec guessed 175 KB for names only. This file also holds parameter lists, return types, enum names, setters and getters. | `facts/manifest.json` |
| Does the same input give the same bytes? | Yes. Two builds from the same cache have the same sha256. The manifest records a hash of the generator's own files, not a git commit, so unrelated commits do not change it. | `node tools/build-facts.mjs` twice |
| Do the spec's 17 sample answers match? | 16 match. One is finer than the spec. | below |

Symbols per stable release (classes, members, signals, constants, annotations):

| Release | Symbols | Spec | Deprecated | Spec |
|---|---|---|---|---|
| 4.0 | 18,194 | 18,194 | 0 | 0 |
| 4.1 | 18,645 | 18,645 | 0 | 0 |
| 4.2 | 19,321 | 19,321 | 0 | 0 |
| 4.3 | 20,767 | 20,767 | 189 | 189 |
| 4.4 | 21,970 | 21,970 | 221 | 221 |
| 4.5 | 23,001 | 23,001 | 240 | 240 |
| 4.6 | 23,633 | 23,633 | 270 | 270 |
| 4.7 | 24,402 | 24,402 | 480 | 480 |
| 4.8 | 24,949 | 24,949 | 521 | 521 |

The one finer answer: the spec says `Node.is_node_ready` came in 4.1. The facts say 4.0.3. A patch release got a backport, and the spec only looked at minor tags. For a project that says `4.0` the scanner uses the newest 4.0.x, so the rule stays quiet there. A `--godot 4.0.1` run flags it.

Other things the generator found that a list typed from memory would miss:

- `deprecated="..."` attributes exist only from 4.3. Before that, deprecation has to come from the upgrade guides, and V012 does not claim anything for 4.0 to 4.2.
- Members move to a base class between versions (`AnimationPlayer.animation_finished` moved to `AnimationMixer` in 4.2). Every lookup walks the inheritance of the version in question, so a move does not look like a removal.
- A setter or getter name is a callable member (`set_visible`) even when the property is the documented name.
- The class reference is not the whole engine. Probing running engines found two things the reference lacks. The first is 115 names on 26 classes that work but have no entry, such as stored properties the editor hides. The second is 26 compatibility names on 10 classes that still work after a rename. Both lists live in `facts/runtime.json`, merged from the runs on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8. A compatibility name counts as deprecated (V012), not as removed. A second list comes from the engine's source instead of a running engine. A class can take an old name in a `_set` function that no property list shows (section 3e).

## 2. The parser

| Question | Answer | Evidence |
|---|---|---|
| Does a hand-written parser read real GDScript? | 14,949 files and 1.09 million lines in 2.8 s (about 380,000 lines per second). Errors in 44 files, all under `.100x/ref` and `.100x/source` of one project, which hold reference dumps with a literal ellipsis in the code. Zero errors in any file that is part of a project. | `parse-all` run over the three demo corpora and 11 real projects |
| What happens to Godot 3 code? | It parses into an `Unparsed` node that keeps its tokens, so `export (int) var x setget ...` still gets a finding instead of an error. | rule V002 |

## 3. What the engine does

Every row ran on 4.8.

**`--check-only --script x.gd` exits 0 even when `x.gd` has parse errors.** The errors are on stderr:

```
SCRIPT ERROR: Parse Error: <message>
          at: GDScript::reload (res://x.gd:12)
```

The exit code means nothing. The check reads stderr.

**`--import` writes into the project.** It creates `.godot/` and a `.gd.uid` next to every script. A plain run of a small project (two scripts and a scene, no images) wrote nothing. A project with images needs the import first. So the engine only ever runs on a throw-away copy in a temp folder, and it never opens the original.

**Script mode has no autoloads.** A script that names an autoload gets `Compile Error: Identifier not found: Name`, spelled right or not. The check drops these messages when the name is in `[autoload]` of `project.godot`, and says how many it dropped.

**The engine does not find unknown members on a typed object.** `material.flags_unshaded = true` on a `StandardMaterial3D` loads, and fails when the line runs. The same for `collision.collider` (a `KinematicCollision2D`), `$Start.window_title` and `$States/Stagger.knockback_direction`. A running 4.7.2 answers `"flags_unshaded" in StandardMaterial3D.new()` with false for all four. This is the gap the scanner fills, and why the engine is an oracle for syntax, names and base classes and not for everything.

**An engine callback with the wrong signature is a parse error.** Measured with 23 planted mistakes in five files: the scanner's T012 reports the same 23 lines and no other. What the engine accepts and refuses:

| Declared | Result |
|---|---|
| fewer parameters than Godot passes (`func _process():`) | refused |
| an extra required parameter (`func _ready(delta):`) | refused |
| an extra parameter with a default (`func _physics_process(delta: float, extra: int = 0)`) | accepted |
| a parameter of a wider type (`_unhandled_input(event: Object)`, `event: Resource`) | accepted |
| a narrower or unrelated parameter type (`event: InputEventKey`, `event: Node`) | refused |
| `int` for `float`, `String` for `StringName`, `Vector2i` for `Vector2` | refused: no implicit conversions |
| a narrower return type (`-> Control` where Godot returns `Object`, `-> int` where it returns `Variant`) | accepted |
| a different return type (`-> int` for `bool`, `-> Array` for `PackedStringArray`) | refused |
| any return type other than `void` where Godot returns `void`, `Variant` included | refused |

**The engine refuses a physics change made inside a physics signal.** Setting `area.monitoring = false` inside a `body_entered` handler prints `Function blocked during in/out signal. Use set_deferred("monitoring", true/false).` and `monitoring` keeps its old value. The spec's other wording ("Can't change this state while flushing queries") is not what 4.7.2 prints.

**`--headless` does not stop every window.** A project with OpenXR enabled raised a native alert on macOS (`OpenXR was requested but failed to start`), and the run waited for a click. With `--xr-mode off` the same project runs in 3.1 s instead of 11.7 s with nothing shown. Every engine run in this repo goes through one function that adds the flag (`SAFE_FLAGS`).

**A run that dies leaves a native dialog for the next launch (macOS).** Every launch of the Godot app goes through AppKit's window restoration, `--headless` included. All official versions share one bundle id, `org.godotengine.godot`. If the last launch of that bundle ended badly, the next one raises "The last time you opened Godot, it unexpectedly quit while reopening windows". A headless run then waits for a click. Killing a run that waits leaves the same mark, so one crash becomes a loop.

Measured on macOS 27.2: a probe made a second `ProjectSettings` with `ClassDB.instantiate`, which is creatable on paper. It crashed Godot 4.7.2 (SIGABRT, twice) and 4.2.2 (SIGTRAP in `ClassDB::creator<ProjectSettings>`, twice). The probe retried in smaller batches and started the engine 22 times in 93 seconds. The last five launches logged `shouldStillRestoreStateAfterPrompting=0`. That value probably marks a launch after the prompt appeared (inferred).

The builds differ. 4.2.2 and 4.4.1 reach the restoration code even for `--version`. 4.6.3 and 4.7.2 did not in `--headless` runs.

The fix has three parts. First, every engine run gets a fresh temporary home (`HOME`, `CFFIXED_USER_HOME`, the XDG folders and the Windows ones) and deletes it afterwards. `NSHomeDirectory()` follows `CFFIXED_USER_HOME` and ignores `HOME`, and the test suite checks this on macOS. Second, the first crash in a process stops every later engine run (`MAX_CRASHES`). Third, the runtime probe never makes an instance of a singleton, an editor class or an OpenXR class, and it stops at its first failed run.

After the change, 4.2.2 and 4.4.1 still log the restoration line, now with `shouldStillRestoreStateAfterPrompting=1` (no prompt). `~/Library/Saved Application State` holds nothing for Godot. I infer, but have not shown, that the isolated home also contains a crash inside an isolated run, because AppKit keeps the state under the home folder.

**`override.cfg` injects an autoload and changes project settings.** Placing `override.cfg` in the project folder with an `[autoload]` entry started the autoload before the main scene, and `common/physics_ticks_per_second=120` took effect. Removing the file removed the autoload. This is how the probe adds its recorder without touching the user's `project.godot`.

**`--fixed-fps` and `--quit-after` make a run deterministic.** `--fixed-fps 30 --quit-after 60` ran 60 process frames with a delta of 1/30, and 119 physics frames at 60 ticks (239 at 120 ticks). The run took about a second of wall time. The first frame's delta is not 1/30 (it was 0.025), so the probe compares game-time checkpoints and not frame numbers.

## 3b. Scenes and paths: what the engine prints

Each row ran in `--script` mode on a small project, in a home of its own. The first column names the rule that uses the row for its `why` text. `tools/probes/scene-messages.gd` runs the F001, F002, V008, R012, R003 and R002 rows on any engine. "All five" means 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8.

| Rule | Mistake | What the engine does |
|---|---|---|
| R005 | `[connection]` to a method that does not exist | Nothing. The scene loads, the signal fires and no message appears (4.2.2, 4.4.1, 4.6.3, 4.7.2, 4.8). The mistake is silent, which is why a rule has to find it. |
| F001 | `parent="Ghost"` with no node `Ghost` | A warning, "Parent path './Ghost' for node 'Child' has vanished when instantiating". The node ends up under the root with the name `Ghost#Child` (all five). |
| F001 | Two siblings with one name | No message on any of the five. 4.2.2 and 4.4.1 keep only the later node. 4.6.3, 4.7.2 and 4.8 keep both under one name. |
| F002 | `ext_resource` path with no file | An error, "Resource file not found: res://missing.png (expected type: Texture2D)", and "referenced non-existent resource". The scene still loads and the property stays empty (all five). |
| F002 | `ExtResource("9_nope")` that nobody declared | The whole scene fails to load and `load()` returns null (all five). The same for an undeclared `SubResource`. Only 4.2.2 says which id: "Can't load cached ext-resource id: 9_nope". 4.4.1 and later print "Parse error." and the file and line, so on them the scan is the only thing that names the id. |
| V008 | `type="KinematicBody2D"` in a scene | No message. The node comes up as a `CharacterBody2D` (all five). The alias list in the source is the same for every minor from 4.0 to 4.8. |
| V008 | `format=2` header over Godot 4 content | Loads without a message (all five). 97 official demo scenes in the 4.2 demo repository have this header. |
| R012 | `load("res://nope.png")` | An error, "Resource file not found", and the call returns null (all five). |
| R012 | `const A = preload("res://nope.gd")` | A parse error, "Preload file ... does not exist". The script does not load (all five). |
| R003 | `$Missing` | An error, `Node not found: "Missing" (relative to "/root/Main")`, and null. The first use of the result fails (all five). |
| R002 | `Input.is_action_pressed("nope")` | An error, `The InputMap action "nope" doesn't exist.`, and the answer false. `get_vector` prints it for each of its four actions, twice (all five). |
| P003 | `run/main_scene` names a missing file | "Cannot open file 'res://nope.tscn'" and "Failed loading scene" (all five). The exit code is 1 on 4.2.2 and 4.4.1 and 0 on 4.6.3, 4.7.2 and 4.8. |
| P003 | No main scene at all | "Can't run project: no main scene defined in the project." (4.2.2, 4.7.2). The exit codes this row first gave (255 and 1) did not repeat. With `--quit-after 2`, 4.2.2, 4.4.1, 4.6.3 and 4.7.2 did not end by themselves, so the time limit stopped them, and the pre-release build then tested (4.8-rc1) ended with exit code 1. So no run of this tool starts a project that has no main scene: `probe` asks for `--scene` first. |
| P005 | A merge-conflict marker, a section header that never closes, a value that never closes, or `project.godot` saved as UTF-16 | The project does not load: "Error parsing '.../project.godot' at line N: ... File might be corrupted." and "Couldn't load file ..., error code 43", and the game does not start. The exit code is 1 on 4.2.2 and 0 on 4.7.2 (run with `--path` and `--quit-after 30`, on those two). The line the engine names counts the line ends it has passed, so it is the line above the one it was reading: for a conflict the line above `=======`, for a section that never closes the line above the header, for a value that never closes the last line. The scan names the line with the damage. |
| P005 | A line with no `=` and no brackets, before a setting | No message, and the file loads. The engine reads the line together with the name of the next setting, so that setting is lost, and a section header right after it is read as more of the same line. With such a line before `run/main_scene`, the run ended with "Can't run project: no main scene defined in the project." and the time limit had to stop it (4.2.2, 4.7.2). |
| (P001/P002) | An `[autoload]` path with no file | "Failed to instantiate an autoload, can't load from path: res://nope.gd." |

**Godot 3 class names mostly still load.** The engine keeps 172 aliases (`ClassDB::add_compatibility_class`), the same count in every minor from 4.0 to 4.8. A probe put each of the 200 renamed classes in a scene on 4.2.2 as a `[node]`. 69 came up as another node class, so `KinematicBody2D`, `Sprite`, `Spatial` and `MeshInstance` load. The other 131 became a plain `Node` with the warning `cannot be created. A placeholder will be created instead.`

The aliases in the source predict the result for 194 of the 200. The other six are abstract classes (`Light`, `Joint` and four more), which have an alias target and no way to make an instance. The spec's V008 (`format=2` means Godot 3) was wrong. A rule on class names has two outcomes: a quiet swap or a placeholder.

**One probe crashed the engine on the way out.** That scene held 200 node types at once. 4.2.2 printed every answer and its `@@DONE@@` line, then crashed during shutdown (a null read, with a crash report). I did not repeat it. The alias table now comes from the source files for the eight minor versions (`tools/build-compat.mjs`), and the one successful run is the check. The crash happened inside the isolated home and the breaker ended engine use for that process.

## 3c. `:=` and Variant: what the engine refuses

`var x := <expr>` takes the type of `<expr>`. When there is none to take, the script does not load. The engine says one of two things. The first is `Cannot infer the type of "x" variable because the value doesn't have a set type`. The second comes when the engine knows the value is a Variant: `The variable type is being inferred from a Variant value, so it will be typed as Variant. (Warning treated as error.)` That one is an error by default.

150 one-line probes ran on 4.2.2 and 4.7.2, and the fixtures of T001 ran on 4.4.1, 4.6.3 and 4.8 as well (`tools/engine-agree.mjs`). The answers are the same everywhere except the two rows at the end.

| The engine refuses `:=` when the right side is | The engine accepts `:=` when the right side is |
|---|---|
| a variable, parameter or member declared without a type, also in `s * 2`, `-s`, `s == 5`, `s in [1]` and `self.s`, even when its initializer shows a type (`var s = 100`) | a typed variable, a `:=` variable, a constant |
| `d["hp"]`, `a[0]` or `d.hp` on an untyped Array or Dictionary, `dict.values()[0]`, `E.keys()[0]` | `Array[int]` index, packed array index, `String` and `Vector2` index, `CONST_DICT["a"]`, `Enum["A"]`, `get_children()[0]` |
| the loop variable of `for e in untyped_array` and `for k in dict` | `for c in get_children()`, `for i in range(3)`, `for x in typed_array` |
| a function declared without `->`, even one with no `return` | `-> int` |
| utility functions that return Variant: `clamp`, `max`, `min`, `lerp`, `abs`, `sign`, `snapped`, `floor`, `ceil`, `round`, `wrap`, `str_to_var`, `weakref` | `randi()`, `lerpf()`, `str()`, `int()`, `len()` |
| `get()`, `get_meta()`, `call()`, `callv()`, `get_indexed()`, `Callable.call()`, `JSON.parse_string()`, `Dictionary.get()`, and `pop_back`, `pop_front`, `front`, `back`, `pick_random`, `min`, `max` on an Array (typed or not) | `Array.size()`, `Dictionary.size()`, `emit_signal()` |
| a property or method the object's class does not have: `$Label.text`, `$Player.position.x`, `get_parent().health`, `body.health` with `body: Node2D`, `$Foo.take_hit()`, `Node.new().foo`, `get_tree().current_scene.score`, `load("a.tres").foo` | `$Foo.name`, `$Foo.get_child_count()`, `get_parent().name`, `get_tree().create_timer(1.0)` |
| `await` on a signal | `await` on a typed function |
| `1 if c else 2.0`, `"a" if c else &"b"`, `1 if c else true` (two value types) | `1 if c else 2`, `$Foo if c else null`, `Node2D` and `Node` in one `if` |
| a call on an untyped parameter or a variable declared without a value, and on a variable that the code assigns again later | a call on `var n = Node.new()` or `var s = "abc"` (the initializer's class answers: `n.get_child_count()` is an int) |
| a property of a variable with an initializer (`var v = Vector2(1, 2)` then `v.x`) | |

Only two answers differ. 4.2.2 refuses `"hp %d" % s` with an untyped `s` and 4.7.2 accepts it, so the rule leaves `%` alone. `Dictionary[String, int]` does not parse before 4.4. From 4.4 the engine types its index and accepts it. A property that does not exist on a value type (`Vector2().foo`) is a different, harder error ("Cannot find member"), and the rule does not add to it.

**A refused `:=` is not always a Variant afterwards.** The first version of the rule treated every variable declared with a refused `:=` as a Variant, so it reported every line that read the variable too. The 4.2.2 differential on the official demos showed the mistake: `2d/physics_tests` and `3d/physics_tests` each had two reports that the engine did not make. In them the engine refuses `var template_body := create_rigidbody_box(...)`, and `var box := template_body.duplicate()` two lines later loads. Probes on 4.2.2 and 4.7.2 (the same answers) found the rule. After the refusal the engine still types the variable with the class behind the value, when there is one:

| Behind the refused value | The variable afterwards | Lines that read it |
|---|---|---|
| a class: an untyped variable that holds `Node.new()`, a member with an initializer, a call to a script function without `->` whose `return` statements give a class | that class | `var z := a`, `a.name`, `a.mass`, `a.get_name()` and `a.duplicate()` load. The engine refuses `a.unknown()`. |
| nothing: a parameter, `d["k"]`, `clamp()`, `get_meta()`, `null`, `$Label.text`, `p.foo()`, `p + 1`, a function that returns its parameter, a member with no initializer | a Variant | the engine refuses every line that reads it |

On a variable that only has an initializer hint (`var n = Node.new()`), a method call answers through the hint (`n.get_child_count()` is an int). A property read does not, so the engine refuses `n.name` and `n.mass`. On 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8 the engine prints every error of a script, not only the first.

The rule now follows this (`analysis/variant.mjs`). It flags a line that reads a refused variable only when nothing is behind the value. It does not report `a.unknown()` or `a + 1` on a variable with a class behind it, which is safe. The fix changes `:=` to `=`. That can make a later `:=` line refused, because the variable lost its class, so `fix` repeats until the count stops changing (`cascades: true` on the rule).

The first 4.2.2 run of this probe said "ok" for every case. The engine writes colour codes into the pipe on 4.2 (`ESC[1;35mSCRIPT ERROR:ESC[0;95m`), and the oracle's pattern did not match them. The oracle now strips them (`tests/oracle.test.mjs`), and every 4.2.2 row above comes from a run after that.

## 3d. Signals, clicks and the pause: what the engine does

Four probe scripts in `tools/probes/` build the case in code, run it and print what happened. `node tools/run-probe.mjs tools/probes/layer-order.gd --godot 4.2` runs one in an empty project, with the safe flags and a home of its own. 4.2.2 and 4.7.2 gave the same answers to every question below. Only the wording of messages and the line numbers in the engine's own source differ.

**The engine never runs a signal handler with the wrong number of parameters (R016).** `signal-arity.gd` connects a signal that sends one argument to handlers of other shapes and emits it. The engine prints `Error calling from signal 'one_arg' to callable: 'Node::no_params': Method expected 0 arguments, but called with 1.` (4.7.2 writes `argument(s)` and adds a GDScript backtrace) and the body of the handler does not run. It is the same for too many parameters, for a lambda with none, and for `Button.pressed` into a handler with one (`expected 1 arguments, but called with 0`). A parameter with a default may be left out, and `bind(9)` adds one argument.

**A paused tree gives input only to nodes that keep running (L010).** `pause-and-clicks.gd` pushes a key and clicks while `get_tree().paused` is true.

| Process Mode of the node, or of the nearest node above it that sets one | `_input` and clicks while paused |
|---|---|
| Inherit all the way up (the default) | none: the node gets nothing |
| Always | yes |
| When Paused | yes, and only then: it gets nothing while the game runs |

A button whose parent is Pausable stays dead for the whole pause. So a menu with a Resume button in a paused tree can never lift the pause. The same goes for a script that unpauses in `_input` or `_unhandled_input`.

**A control takes a click whatever it looks like (U001).** `mouse-filter.gd` lists every Control class by the default Mouse > Filter, and puts a full-size node of each common kind over a listener of `_unhandled_input`.

| Default | Classes (4.2.2, and 4.7.2 adds `FoldableContainer`, `GraphFrame` and `VirtualJoystick` to Stop) |
|---|---|
| Stop | `Control`, `Panel`, `PanelContainer`, `ColorRect`, `ReferenceRect`, `RichTextLabel`, every button, every range and slider, `LineEdit`, `TextEdit`, `ItemList`, `Tree`, `TabBar`, `VideoStreamPlayer`, `GraphEdit`, `GraphNode` |
| Pass | `TextureRect`, `TextureProgressBar`, `ColorPicker`, `SubViewportContainer`, `ScrollContainer`, `TabContainer` and every other container |
| Ignore | `Label`, `NinePatchRect` |

A full-size node on Stop keeps a click from the controls under it and from `_unhandled_input` (`pause-and-clicks.gd`, step D1). A node on Pass keeps it from the controls under it too (`layer-order.gd`, F1) but hands it up, so `_unhandled_input` still hears it (D2). Only Ignore lets a click through to a button below (D3). A ColorRect whose colour has alpha 0 still takes the click, and so does one whose `modulate` or `self_modulate` has alpha 0. A node with `visible = false` does not.

**Which control gets the click is a matter of draw order (U001).** `layer-order.gd` puts a button and a transparent full-screen overlay in 25 arrangements and clicks the button. One rule explains every answer. The control on the higher canvas layer wins, and on the same layer the one later in tree order wins. The child index of a CanvasLayer plays no part. A CanvasLayer in an earlier branch of the tree loses to one in a later branch, whatever its position among its siblings.

A node that is not under a CanvasLayer is on layer 0. It ties with a CanvasLayer whose layer is 0, so tree order decides between them. Layer 1 is above it and layer -1 below it. A button inside the overlay always gets the click.

U001 follows this order. `tests/u001-order.test.mjs` holds each arrangement with the engine's answer. The rule speaks in two cases. A clickable control sits under the overlay, or a script waits for a click in `_unhandled_input` while the overlay is on Stop. The official demos have none: 0 reports on 363 projects (`master`, 4.3 and 4.2 branches). It found none on 15 of the author's own projects either, which I read and did not run.

## 3e. Godot 3 names the engine still takes

**A class can keep taking an old property name that its reference no longer lists (V010, V012, V013).** The class has a `_set` function of its own, behind `#ifndef DISABLE_DEPRECATED`, that catches the old name and hands the value to the new property. A few classes have a `_get` as well.

`tools/build-compat.mjs` reads both from the engine source at the last tag of each minor version. The result is 75 names on 30 classes in `facts/compat_classes.json` under `setters`, with the versions that take each one. `tools/probes/compat-names.gd` sets the common ones by their string and prints the Godot 4 property that should have changed. 4.2.2 and 4.7.2 gave the same answers.

| Old name | What the engine does with it | Versions |
|---|---|---|
| `StandardMaterial3D.flags_unshaded`, `flags_transparent`, `params_cull_mode`, `emission_energy` and 30 more | Sets `shading_mode`, `transparency`, `cull_mode`, `emission_energy_multiplier` | 4.0 and later |
| `RectangleShape2D.extents` and the same name on `BoxShape3D`, `Decal`, `ReflectionProbe`, `VoxelGI` and others | Sets `size` to twice the value, and reading `extents` gives half of `size` back | 4.0 and later |
| `Label.align` and `valign` | Set `horizontal_alignment` and `vertical_alignment` | 4.3 and later. On 4.2.2 a typed `label.align = 1` stops with `Invalid set index 'align' (on base: 'Label')` |
| `RichTextLabel.bbcode_text`, `TextureRect.expand`, `AnimatedSprite2D.frames`, `CSGBox3D.width`, `Environment.background_sky` | Set `text`, `expand_mode`, `sprite_frames`, `size.x`, `sky` | 4.0 and later |

Setting is not reading. 23 of the 75 names have a `_get` too (`extents`, the navigation names). The other 52 can only be set: `material.get("flags_unshaded")` gives null, and `var seen = material.flags_unshaded` stops with `Invalid get index 'flags_unshaded' (on base: 'StandardMaterial3D')` on 4.2.2 and `Invalid access to property or key` on 4.7.2. So `material.flags_unshaded = true` works and is advice (V012), a read of it fails (V013), and a name no `_set` takes, like `material.made_up_flag`, is still an invented name (A001). Before I measured this, V013 called every one of these a name Godot 4 does not have, and that is wrong for the assignment.

**What the scanner tells a project that targets a newer Godot than the facts.** The facts end at 4.8 and a project can say `4.9`. A name missing from the facts may be something 4.9 added: before 4.8 shipped, `Input.get_joy_num_touchpads` was such a name, present in the 4.8-rc1 engine and in no 4.7.2 class reference. So A001 and A007 become advice there (`judgment` confidence), say what the facts cover, and point to `check` with an engine of that version.

## 3f. Playing a scene at other frame rates: what the probe sees

`unslop probe` plays one scene five times for the same game time and compares where each node ends up. Two runs differ in frame rate (30 and 144 frames per second). Two differ in physics tick rate (30 and 120 per second). The fifth repeats the first. The recorder is an autoload that `override.cfg` adds to a copy of the project (section 3), so `project.godot` stays as it is. It prints one line every third of a game second between two marker lines, and the probe reads nothing else as a sample.

The lab in `tests/fixtures/probe/lab` has one script for each mistake of the D family and two scripts that are correct. The engine printed these numbers. The tests keep one set of runs (`tests/fixtures/probe/runs`), and the engine test checks every sample of a new run against it.

| Node and what its script does | Distance in 3 s at 30 and 144 fps | Distance in 3 s at 30 and 120 ticks per second | Verdict |
|---|---|---|---|
| Enemy: `position.x += 2` in `_process` | 180 and 864 | 360 and 360 | fail (D001) |
| Walker: `velocity.x = speed * delta` before `move_and_slide()` | 6 and 6 | 12 and 3 | fail (D002) |
| Cam: `lerp` to the player with the weight 0.1 in `_process` | 397.18 and 400 | 399.937 and 399.939 | fail (D003) |
| Good: `position.x += 120.0 * delta` | 359 and 360.835 | 362 and 359.5 | ok |
| Player: `Input.get_axis` into `move_and_slide()`, with the key held | 400.001 and 400.001 | 400 and 399.999 | ok |
| Spawner: makes a bullet every 30 frames | does not move | does not move | still (D005) |

The Spawner never moves, but what it makes does. It made three bullets in three seconds at 30 fps and fourteen at 144 fps. The probe cannot compare a node that one run lacks, so it counts these and names the spawner's script. Five of the bullets exist in both physics runs. The probe compares them there, finds that they agree, and reports them as compared at one rate only.

The verdict starts from the largest gap between the two runs at one game time. The probe takes off two ticks of slack and divides by the distance the node travelled. A share under 0.02 counts as the same, and 0.1 or more counts as different. A camera that trails its target ends within 2% of the same place at both rates. It differs on the way there, so the probe compares the whole path and not the end.

The probe follows a 3D scene in three dimensions and compares a turn as a turn. `three_d.tscn` in the lab has a node that adds 0.05 radians to `rotation.y` in each `_process`. It turned 4.5 radians in 3 s at 30 fps and 21.6 at 144 fps (fail, D001). A `CharacterBody3D` that sets `velocity.x = 5.0` travelled 15 units at every rate (ok). A node that moves on a sine of accumulated delta stays ok.

What the probe cannot see:

- **Anything drawn.** The runs are headless and draw no frame, so the probe cannot compare a shader or a particle system.
- **Other input.** The probe holds the move-right action by default, and `--actions` names others.
- **Chance.** A node that uses `randf()` differs from itself. The fifth run repeats the first, so such a node gets the verdict `unclear` and not `fail`.
- **A scene that needs the player.** It plays one scene from its start and cannot get past a menu.

## 3g. The message table: engine text to rule

`check` reads what the engine prints and says which rule explains it. The patterns are in `engine/messages.mjs`. Each row below is one of them, with the text 4.7.2 printed for a small file of its own (`tests/fixtures/engine-messages.mjs`). `node tools/engine-messages.mjs` runs every case on every engine it finds. All 26 cases ran on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8, and each gave the rule in the table. The last column says where the engines differ.

A star means the facts pick the rule. A Godot 3 name gives the V rule for that kind of rename. A name newer than the project gives V010, and a name the version has dropped gives V011. Any other unknown name gives A001, and these rows use made-up names.

| Case | What the engine prints | Rule | Where the engines differ |
|---|---|---|---|
| `infer-no-type` | `Cannot infer the type of "x" variable because the value doesn't have a set type.` | T001 | Nowhere. |
| `infer-variant` | `The variable type is being inferred from a Variant value, so it will be typed as Variant. (Warning treated as error.)` | T001 | Nowhere. |
| `indent-mixed` | `Mixed use of tabs and spaces for indentation.` | T013 | 4.4.1 and 4.6.3 name the line before the faulty one. |
| `indent-spaces` | `Used space character for indentation instead of tab as used before in the file.` | T013 | 4.4.1 and 4.6.3 name the line before. |
| `indent-after-blank` | `Used space character for indentation instead of tab as used before in the file.` | T013 | With a blank line between, 4.4.1 and 4.6.3 name the last line with code, two lines early here. |
| `signature` | `The function signature doesn't match the parent. Parent signature is "_ready() -> void".` | T012 | Nowhere. |
| `move-and-slide` | `Too many arguments for "move_and_slide()" call. Expected at most 0 but received 1.` | V005 | Nowhere. |
| `arguments` | `Too few arguments for "helper()" call. Expected at least 2 but received 1.` | A002 | Nowhere. |
| `node-default` | `The default value uses "$" which won't return nodes in the scene tree before "_ready()" is called. Use the "@onready" annotation to solve this. (Warning treated as error.)` | T003 | 4.2.2 and 4.4.1 say "is using" where the others say "uses". |
| `onready-export` | `"@onready" will set the default value after "@export" takes effect and will override it. (Warning treated as error.)` | T004 | Nowhere. |
| `member-redefined` | `Member "position" redefined (original in native class 'Node2D')` | T009 | Nowhere. |
| `member-redefined-script` | `The member "speed" already exists in parent class res://member_base.gd.` | T009 | Nowhere. |
| `native-override` | `The method "get_name()" overrides a method from native class "Node". This won't be called by the engine and may not work as expected. (Warning treated as error.)` | T019 | Nowhere. |
| `not-declared` | `Identifier "nope_name" not declared in the current scope.` | A001* | Nowhere. |
| `autoload` | `Compile Error: Identifier not found: GameState` | A001* | Nowhere. The check sets it aside when the name is in `[autoload]`. |
| `function` | `Function "nope_function()" not found in base self.` | A001* | Nowhere. |
| `static-native` | `Static function "nope_static()" not found in base "GDScriptNativeClass".` | A001* | Nowhere. The message does not name the class. |
| `static-script` | `Static function "nope()" not found in base "res://static_base.gd".` | A001* | Nowhere. |
| `static-builtin` | `Function "nope_static()" not found in base Vector2.` | A001* | 4.2.2 adds `Cannot find constant "nope_static" on base "Vector2".`, which has no rule. The other four add `Cannot find member "nope_static" in base "Vector2".`, which gives A001. |
| `member` | `Cannot find member "nope_member" in base "Vector2".` | A001* | 4.2.2 adds `Cannot find property "nope_member" on base "Vector2".`, which has no rule. |
| `type` | `Could not find type "NopeType" in the current scope.` | none | Nowhere. A type nobody knows belongs to no rule. |
| `base-class` | `Could not find base class "NopeBase".` | none | Nowhere. |
| `preload` | `Preload file "res://nope.gd" does not exist.` | R012 | Nowhere. |
| `scene-file` | `Resource file not found: res://missing.png (expected type: Texture2D)` | F002 | A second line, `res://scene_file.tscn:6 - Parse Error: [ext_resource] referenced non-existent resource at: res://missing.png`, has no rule. 4.2.2 leaves off its last full stop. |
| `scene-parent` | `Parent path './Ghost' for node 'Child' has vanished when instantiating: 'res://scene_parent.tscn'.` | F001 | 4.2.2 prints `''` where the others print the scene. |
| `scene-class` | `Node Root of type NoSuchClass cannot be created. A placeholder will be created instead.` | V008 | Nowhere. A first line, `Cannot get class 'NoSuchClass'.`, has no rule. |

The last two rows, F001 and V008, show only when `--deep` builds the scene. Two more patterns need a node that runs and so come from `tools/probes/scene-messages.gd`: `Node not found: "Missing" (relative to "/root/Main").` (R003) and `The InputMap action "nope" doesn't exist.` (R002). Both read the same on all five.

**The table found four faults in the patterns. Each now has a fix and a test.**

- T003 did not match from 4.6 on, because the engine changed "is using" to "uses".
- `Identifier not found` never matched, because the engine prints it with `Compile Error: ` in front.
- `Static function ... not found in base` did not match when the engine puts the base in quotes, which it does for every static call to a class.
- 4.4.1 and 4.6.3 name the line before an indentation fault. The first fix covered one message and one line. It now covers both messages and takes the next line with code, so a blank line or a comment between them does not lose the link. It takes only an indentation finding from that line and no other rule's finding.

**Messages used to land on the wrong file.** The check script printed its file markers on standard output, and the engine prints its errors on standard error. The reader gets the two pipes in any order. On a busy machine a message about one scene landed on the file after it. Scene messages carry no line, so the file is all that ties them to a finding. The markers now go to standard error with the messages.

## 3h. What the running game prints

`explain` reads what a game prints while it runs and says what each message means. [`docs/runtime-messages.md`](runtime-messages.md) holds the evidence. It has 116 small scripts that each do one wrong thing, run on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8. One table shows the messages of each kind, and another shows where the engines word one differently. `node tools/runtime-messages.mjs` runs them again.

## 3i. An input action written by hand

R002 reports an input action that the project does not define. An agent has to write the action into `project.godot` itself when the person cannot. `tools/probes/input-action-entry.gd` runs with `--append tools/probes/input-action-entry.cfg`, which adds three `[input]` entries to the project before the engine starts: one in the form the editor writes, one with two keys, and one that names only the key (`Object(InputEventKey,"physical_keycode":32)`).

On 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8 all three are defined, with one, two and one keys. A Space key event matches `jump` and `tiny`, the left arrow and A match `move_left`, and Enter does not match `jump`. The engines differ only in how `as_text()` words a key: "Space (Physical)" and "Left (Physical)" on 4.2.2 and 4.4.1, "Space - Physical" and "Left" on 4.6.3, 4.7.2 and 4.8. `references/domains/input.md` gives the one-key form and the key codes, which come from the facts.

## 4. The scanner against the engine

**T001 on mutated demos.** A finding is only as good as its answer to "would the engine refuse this line?". I turned every untyped `var x = expr` in the 108 projects of the 4.2 demo branch into `var x := expr` in a throw-away copy. The 4.2.2 engine then said which copies it refuses (`node tools/mutate-agree.mjs <corpus> 4.2`, with the corpus from `node tools/fetch-corpus.mjs`). 1509 lines changed and the engine refused 341. T001 reported 309 of those 341 and nothing else: 0 false positives.

Of the 32 it did not report, 30 are `preload("res://...")` lines or a constant that holds one. The copy has text files only, so the asset is missing and the engine refuses for that reason. In a project that has its assets, `var x := preload("res://a.png")` loads, and T001 is right to stay silent. 

The last two are `var top_uvs := uvs` in `3d/voxel`, where `uvs` holds the result of a static function that has no `->` and returns an array literal. The engine types `uvs` as a Variant, and T001 believes the array. That is a miss and not a false report. I left it alone until a probe says how the engine types a plain `var x = f()` of such a function.

**The scanner on unchanged demos.**

I compared the engine and the scanner on the 132 projects of the official demo repository (`master` branch), using a 4.7.2 engine. Both read the same copy.

| | Count |
|---|---|
| Errors the engine printed | 133 |
| Errors the scanner also reported (ten calls to `Input` functions newer than 4.7.2, one plugin class, one call to a function the node does not have) | 12 |
| Engine errors the scanner did not report | 121 |
| of which: a file the sparse copy does not have (`Preload file ... does not exist`, the errors that follow from it) | 75 |
| of which: an autoload name (script mode does not start autoloads) | 35 |
| of which: a class that comes from the Android billing plugin | 11 |
| Scanner errors the engine did not report | 4 |

The plugin class was an error when I took this table, and it is now advice that names the plugin. `project.godot` of that demo turns on `GodotGooglePlayBilling`, and the repository does not carry the plugin's folder. A typo and a missing plugin look the same until the scan says which plugin the class may come from (`tests/missing-plugins.test.mjs`). A clone that lacks its addons would otherwise get an error on every class an addon brings.

The scanner missed nothing the engine reports for a reason other than the environment. The check now drops the 35 autoload messages. The 75 asset messages come from the sparse copy (text files only). In a real project they are real errors, and a rule (R012) reports them.

Reading the code found three of the four scanner-only findings, and the engine confirmed them as real bugs in the official demos. The first is `KinematicCollision2D.collider`, a Godot 3 property where 4.x has `get_collider()`. The second is `window_title` on a dialog, where 4.x has `title`. The third is a property that no script declares. One sits in a branch that only runs on web. The engine cannot see any of them until the line runs.

The fourth was wrong. The scanner said `StandardMaterial3D.flags_unshaded` does not exist in Godot 4, and a check of the class database agreed. But the material has a `_set` that takes the old name, so the assignment in the demos works (section 3e). That finding is now advice. Asking whether a class registers a property does not say whether the engine takes the name.

## 5. Where the spec was wrong or too coarse

| Spec | Measured |
|---|---|
| `--check-only` signals failure | It exits 0 and the errors are on stderr. |
| The spec has not tested an injected autoload or `override.cfg` | Works, and the probe records with it. |
| Physics change message "Can't change this state while flushing queries" | 4.7.2 prints "Function blocked during in/out signal." |
| Facts about 4.5 to 4.8 are hypotheses | The 4.5 to 4.8 facts come from the tags, `4.8-stable` among them, which is `6b1d9928d` in the engine repository (see section 6). |
| V008: a `format=2` scene header means a Godot 3 scene | Godot 4 reads it, and the official 4.x demos still carry it (97 scenes in the 4.2 demos). The sign is a Godot 3 class name (section 3b). |
| T001 is about Dictionary, Array and JSON values | The same error covers any Variant: untyped variables, `$Label.text`, `clamp()`, a function without `->` and more (section 3c). |
| `Node.is_node_ready` added in 4.1 | Added in 4.0.3. |
| The index is about 175 KB | 299 KB with signatures, which the checks need. |
| `--headless` is enough to keep a run quiet | Not on macOS with OpenXR on, and not after a crashed launch (see section 3). |

## 6. Engines downloaded for the matrix

| Version | Version string | Commit matches the tag in the facts |
|---|---|---|
| 4.2.2 | `4.2.2.stable.official.15073afe3` | yes |
| 4.4.1 | `4.4.1.stable.official.49a5bc7b6` | yes |
| 4.6.3 | `4.6.3.stable.official.7d41c59c4` | no: the tag `4.6.3-stable` is `35e80b3a8`, and `7d41c59c4` is not in the public repository |
| 4.7.2 | `4.7.2.stable.official.ed1daf0bf` | yes |
| 4.8 | `4.8.stable.official.6b1d9928d` | yes |

Every build knows `--xr-mode`. The 4.6.3 commit difference is why `tools/build-runtime.mjs` asks each binary what it registers. It compares the answer with the class reference of the binary's own version before it writes `facts/runtime.json`. `tools/engine-classes.mjs` does the same for the list of classes alone (section 6b).

## 6b. Five engines against the facts and the tests

**The classes.** `node tools/engine-classes.mjs` has each engine print the classes it registers (`tools/probes/class-list.gd`, which instantiates nothing) and puts the list next to the facts for the engine's own version.

| Engine | Classes in the engine | Classes in the facts | Only in the engine | Only in the facts | Documented and missing | Undocumented and not listed |
|---|---|---|---|---|---|---|
| 4.2.2 | 892 | 918 | 16 | 42 | 0 | 0 |
| 4.4.1 | 968 | 994 | 16 | 42 | 0 | 0 |
| 4.6.3 | 1040 | 1065 | 17 | 42 | 0 | 0 |
| 4.7.2 | 1054 | 1078 | 18 | 42 | 0 | 0 |
| 4.8 | 1086 | 1112 | 17 | 43 | 0 | 0 |

The facts and the engines agree. Every class the reference documents is in the engine, apart from 42 names that are not classes to the engine (43 on 4.8):

- the Variant types (`Vector2`, `String`, `int` and the rest)
- `@GDScript` and `@GlobalScope`, two pages that document functions and constants
- `CSharpScript` and `GodotSharp`, which a Mono build has
- `TextServerFallback`, which the official builds leave out
- `VisionOSXRInterface`, which only the visionOS build registers

Every class the engine has and the reference lacks is an internal one. They are 17 or 18 servers, importers and movie writers that no script needs (`UNDOCUMENTED` in `tools/lib/class-compare.mjs`). The 4.8 engine registers 32 more classes than 4.7.2 (1086 against 1054), and the 4.8 facts document 34 more classes than the 4.7.2 facts (1112 against 1078), among them `FuzzySearch`, `Trail3D`, the `Physics...Result2D` and `3D` classes, and `ShaderGraph`, an internal one the reference does not document. The test `tests/engine-classes.test.mjs` fails when an engine and the facts disagree about anything else.

**The tests.** One command runs the engine tests: `UNSLOP_ENGINE_TESTS=<binary> node --test tests/demo.test.mjs tests/probe.test.mjs tests/engine-messages.test.mjs tests/engine-classes.test.mjs tests/runtime-messages.test.mjs`. They cover the demo before and after `fix`, the probe on 2D and 3D scenes, and the message table. They also compare the classes and the messages of a running game. Without the variable, seven of their tests skip.

The last full run used the tree of commit `e90bb22`, with nothing uncommitted, one engine at a time. The 4.8 row ran on the tree that first carries the 4.8 facts, which has one more test. The wall times depend on the machine: the load average was above 100 when the runs began, because other jobs ran on it.

| Engine | Tests | Passed | Failed | Wall time |
| --- | --- | --- | --- | --- |
| 4.2.2 | 88 | 88 | 0 | 96 s |
| 4.4.1 | 88 | 88 | 0 | 182 s |
| 4.6.3 | 88 | 88 | 0 | 243 s |
| 4.7.2 | 88 | 88 | 0 | 85 s |
| 4.8 | 89 | 89 | 0 | 48 s |

`tests/bakeoff.test.mjs` has one more test that needs an engine. It runs each task of `evals/` as given and with its reference solution through `check` and `probe`, on the engine of the task's version (4.2.2 and 4.4.1), and it passed on the same tree: 21 of 21 tests in the file, 384 s.

## 7. Not settled yet

- **Godot 4.9.** The facts end at 4.8, and 4.9 has no tag yet. A project that names 4.9 gets advice, not an error, for a name the facts lack, and a project that names 4.8 is answered exactly. `tools/watch.mjs` reports the tag when it appears.
- **What the runtime probe skips.** `facts/runtime.json` lists 128 classes that the probe never instantiated: engine singletons, editor classes and XR classes. The static half of the probe still reads what every class registers, so the facts know their undocumented members. Nobody tried the old names that their `_set` functions take on a live instance.
- **Other platforms.** Every engine run happened on macOS with the standard builds. The Linux and Windows rows of the workflows, the Windows search paths and the Windows home variables follow each platform's documented layout and have not run.
