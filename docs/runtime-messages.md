# What Godot says while the game runs

`unslop-godot explain` reads what Godot prints and says what each message means, what usually causes it and what to change. This page is the evidence under its sentences: what five engines printed for small scripts that each do one wrong thing.

```
unslop-godot explain "Invalid call. Nonexistent function 'instance' in base 'PackedScene'."
unslop-godot explain --log run.log
godot --headless --path . 2>&1 | unslop-godot explain -
```

## What ran

`tests/fixtures/runtime-messages.mjs` holds 116 cases. Each is a short script that breaks one thing. One uses a `$Label` that is not in the scene. One connects to a signal that does not exist. One has a handler with the wrong number of arguments. One has `export var` from Godot 3.

`tools/probes/runtime-cases.gd` loads a project that has all of them, runs each for a number of physics frames and prints a marker line before each. The engine runs with `--headless --audio-driver Dummy --xr-mode off`, one engine at a time, in a home folder of its own.

```
node tools/runtime-messages.mjs                 # every engine it finds, compared with the record
node tools/runtime-messages.mjs --godot 4.7     # one engine
node tools/runtime-messages.mjs --table         # the tables below, made from the record
```

The record is `tests/fixtures/runtime-said.json`: the lines each engine printed for each case, with the engine's object numbers and the case's file name replaced (`@X@N`, `#N`, `case.gd`). It holds 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8-rc1. A second run of all five printed the same lines.

`tests/decode.test.mjs` decodes the record without an engine. The decoder explains every line, and each case decodes to the kinds the fixture expects, on each engine. `tests/runtime-messages.test.mjs` runs the cases again on a binary you name:

```
UNSLOP_ENGINE_TESTS=/path/to/Godot node --test tests/runtime-messages.test.mjs
```

## What it does not show

- Eight cases print nothing on any of the five. Three are calls: `pop_back()` on an empty array, a signal emitted with too few arguments, and `emit_signal` for a signal that is not there. Five are parser warnings: an unused variable, shadowing, integer division, unreachable code and a statement that does nothing. A game that loads a script with `load()` gets none of its warnings. `explain` has nothing to read for these, and `scan` finds most of them in the code.
- The engine's source is the only evidence for `Cannot call method 'x' on a previously freed instance.`, and no case runs it. A call on a freed node crashed 4.7.2 in a draft of the probe.
- The decoder reads the lines of the editor's debugger and Output panel by their format. No run here may open a window, so none came from a running editor.
- Godot 4.0, 4.1, 4.3 and 4.5 never ran, nor did a Linux or Windows build. Godot 4.3 reworded the property and index errors. Every pattern takes both wordings, so a 4.3 or 4.5 message reads the same way. No run showed a path with backslashes.
- `Tween ... started with no Tweeners` shows only some frames after the tween starts, so its case waits 12 frames. A shorter wait printed it on some runs and not on others.
- The lines printed when the game quits come after the last case. They differ from one engine to the next and name numbers that depend on what ran before. The last rows of the second table show them.

## The kinds, and one message of each

One row for each kind the decoder knows. A row shows a case and the message of the newest stable engine that prints one (4.8-rc1 only when no other does). The second table shows where the wording moves.

| Kind | Case | Engine | The message |
| --- | --- | --- | --- |
| `leaked-at-exit` | `exit` | 4.7.2 | `9 RIDs of type "CanvasItem" were leaked.` |
| `script-load-failed` | `godot3-static` | 4.7.2 | `Failed to load script "res://case.gd" with error "Parse error".` |
| `node-missing` | `null-onready` | 4.7.2 | `Node not found: "Label" (relative to "/root/Main").` |
| `resource-not-imported` | `load-not-imported` | 4.7.2 | `No loader found for resource: res://pic.png (expected type: unknown)` |
| `resource-missing` | `instantiate-null` | 4.7.2 | `Cannot open file 'res://nope.tscn'.` |
| `blocked-during-physics` | `flush-monitoring` | 4.7.2 | `Function blocked during in/out signal. Use set_deferred("monitoring", true/false).` |
| `input-action-missing` | `input-action-missing` | 4.7.2 | `The InputMap action "nope" doesn't exist.` |
| `signal-arity` | `signal-arity-fewer` | 4.7.2 | `Error calling from signal 'body_entered' to callable: 'Node(case.gd)::_h': Method expected 0 argument(s), but called with 1.` |
| `signal-missing` | `connect-missing-signal` | 4.7.2 | `In Object of type 'Node': Attempt to connect nonexistent signal 'nope' to callable '<anonymous lambda>(lambda)'.` |
| `signal-twice` | `connect-twice` | 4.7.2 | `Signal 'ready' is already connected to given callable 'Node(case.gd)::_h' in that object.` |
| `add-child-conflict` | `add-child-twice` | 4.7.2 | `Can't add child '@X@N' to '', already has a parent ''.` |
| `remove-child-stranger` | `remove-child-stranger` | 4.7.2 | `Condition "p_child->data.parent != this" is true.` |
| `not-in-tree` | `get-tree-null` | 4.7.2 | `Parameter "data.tree" is null.` |
| `wrong-script-base` | `set-script-wrong-base` | 4.7.2 | `Script inherits from native type 'Sprite2D', so it can't be assigned to an object of type 'Node2D'.` |
| `animation-missing` | `animation-missing` | 4.7.2 | `Animation not found: "nope".` |
| `tween-property-missing` | `tween-bad-property` | 4.7.2 | `The tweened property "nope" does not exist in object "@X@N:<Node2D#N>".` |
| `tween-empty` | `tween-bad-property` | 4.7.2 | `Tween (bound to /root/Main): started with no Tweeners.` |
| `change-scene-null` | `change-scene-null` | 4.7.2 | `Can't change to a null scene. Use unload_current_scene() if you wish to unload it.` |
| `json-parse-failed` | `json-parse` | 4.7.2 | `Parse JSON failed. Error at line 0: Expected key` |
| `empty-array` | `array-front-empty` | 4.7.2 | `Can't take value from empty array.` |
| `string-format` | `format-count` | 4.7.2 | `String formatting error: not enough arguments for format string.` |
| `divide-by-zero` | `divide-by-zero` | 4.7.2 | `Division by zero error in operator '/'.` |
| `wrong-value-type` | `assign-type` | 4.7.2 | `Trying to assign value of type 'String' to a variable of type 'int'.` |
| `typed-array-check` | `typed-array` | 4.7.2 | `Condition "!_p->typed.validate(value, "push_back")" is true.` |
| `wrong-argument-count` | `argument-count-dynamic` | 4.7.2 | `Invalid call to function 'g (via call)' in base 'Node (case.gd)'. Expected 1 argument(s).` |
| `freed-object` | none (source) | source | `Cannot call method 'queue_free' on a previously freed instance.` |
| `null-value` | `null-call-untyped` | 4.7.2 | `Invalid call. Nonexistent function 'foo' in base 'Nil'.` |
| `missing-dictionary-key` | `dictionary-key` | 4.7.2 | `Invalid access to property or key 'nope' on a base object of type 'Dictionary'.` |
| `index-out-of-range` | `array-index` | 4.7.2 | `Invalid access of index '5' on a base object of type: 'Array'.` |
| `operand-types` | `operands-string-int` | 4.7.2 | `Invalid operands 'String' and 'int' in operator '+'.` |
| `no-such-method` | `no-method` | 4.7.2 | `Invalid call. Nonexistent function 'nope' in base 'Node2D'.` |
| `no-such-property` | `no-property` | 4.7.2 | `Invalid access to property or key 'nope' on a base object of type 'Node2D'.` |
| `engine-null-parameter` | `typed-array` | 4.8-rc1 | `Parameter "value" is null.` |
| `identifier-not-declared` | `parse-undeclared` | 4.7.2 | `Parse Error: Identifier "nope" not declared in the current scope.` |
| `function-not-found` | `godot3-static` | 4.7.2 | `Parse Error: Static function "get_ticks_msec()" not found in base "GDScriptNativeClass".` |
| `member-not-found` | `parse-function-builtin` | 4.7.2 | `Parse Error: Cannot find member "nope_static" in base "Vector2".` |
| `type-not-found` | `parse-unknown-type` | 4.7.2 | `Parse Error: Could not find type "Nope" in the current scope.` |
| `infer-type-failed` | `parse-infer` | 4.7.2 | `Parse Error: Cannot infer the type of "x" variable because the value doesn't have a set type.` |
| `callback-signature` | `parse-signature` | 4.7.2 | `Parse Error: The function signature doesn't match the parent. Parent signature is "_ready() -> void".` |
| `node-in-default` | `parse-node-default` | 4.7.2 | `Parse Error: The default value uses "$" which won't return nodes in the scene tree before "_ready()" is called. Use the "@onready" annotation to solve this. (Warning treated as error.)` |
| `onready-with-export` | `parse-onready-export` | 4.7.2 | `Parse Error: "@onready" will set the default value after "@export" takes effect and will override it. (Warning treated as error.)` |
| `member-already-exists` | `parse-member-redefined` | 4.7.2 | `Parse Error: Member "position" redefined (original in native class 'Node2D')` |
| `engine-method-override` | `parse-native-override` | 4.7.2 | `Parse Error: The method "get_name()" overrides a method from native class "Node". This won't be called by the engine and may not work as expected. (Warning treated as error.)` |
| `preload-missing` | `preload-missing` | 4.7.2 | `Parse Error: Preload file "res://nope.png" does not exist.` |
| `scene-parent-missing` | `scene-parent-missing` | 4.7.2 | `Parent path './Ghost' for node 'Child' has vanished when instantiating: 'res://case_scene_parent.tscn'.` |
| `scene-class-missing` | `scene-class-missing` | 4.7.2 | `Cannot get class 'NoSuchClass'.` |
| `godot3-keyword` | `parse-export-old` | 4.7.2 | `Parse Error: The "export" keyword was removed in Godot 4. Use an export annotation ("@export", "@export_range", etc.) instead.` |
| `godot3-connect` | `parse-connect-old` | 4.7.2 | `Parse Error: Invalid argument for "connect()" function: argument 2 should be "Callable" but is "res://case.gd".` |
| `static-argument-count` | `argument-count-static` | 4.7.2 | `Parse Error: Too few arguments for "g()" call. Expected at least 1 but received 0.` |
| `unexpected-in-class-body` | `parse-no-colon` | 4.7.2 | `Parse Error: Unexpected "Indent" in class body.` |
| `mixed-indentation` | `parse-indent-mixed` | 4.7.2 | `Parse Error: Used space character for indentation instead of tab as used before in the file.` |
| `bad-indentation` | `parse-unindent` | 4.7.2 | `Parse Error: Unindent doesn't match the previous indentation level.` |
| `missing-colon` | `parse-if-no-colon` | 4.7.2 | `Parse Error: Expected ":" after "if" condition.` |
| `unexpected-after-statement` | `parse-setget-old` | 4.7.2 | `Parse Error: Expected end of statement after variable declaration, found "Identifier" instead.` |
| `unclosed-bracket` | `parse-unclosed` | 4.7.2 | `Parse Error: Expected closing ")" after call arguments.` |
| `ternary-without-else` | `parse-ternary-old` | 4.7.2 | `Parse Error: Expected "else" after ternary operator condition.` |
| `constant-assigned` | `parse-const-assign` | 4.7.2 | `Parse Error: Cannot assign a new value to a constant.` |
| `typed-value-mismatch` | `convert-argument` | 4.7.2 | `Parse Error: Cannot pass a value of type "String" as "Vector2".` |
| `void-or-missing-return` | `parse-return-void` | 4.7.2 | `Parse Error: A void function cannot return a value.` |
| `duplicate-name` | `parse-duplicate-var` | 4.7.2 | `Parse Error: There is already a variable named "a" declared in this scope.` |
| `non-static-call` | `parse-non-static` | 4.7.2 | `Parse Error: Cannot call non-static function "g()" from the static function "f()".` |

A kind that the table lists does not need the exact wording. Every pattern in `skills/unslop-godot/scripts/lib/decode/catalog.mjs` matches anywhere in the message, so a prefix such as `SCRIPT ERROR: `, `Parse Error: ` or an editor's timestamp does not matter. The command prints a message that no kind matches as not recognised, with the line it came from.

## Where the engines differ

41 of the 116 cases print another wording, or another number of messages, on at least one engine, and so do the lines at quit. Engines that print the same lines share a row.

| Case | Engines | What they print |
| --- | --- | --- |
| `null-get-untyped` | 4.2 | `Invalid get index 'position' (on base: 'Nil').` |
| `null-get-untyped` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'position' on a base object of type 'Nil'.` |
| `null-get-typed` | 4.2 | `Invalid get index 'position' (on base: 'Nil').` |
| `null-get-typed` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'position' on a base object of type 'Nil'.` |
| `null-set-untyped` | 4.2 | `Invalid set index 'position' (on base: 'Nil') with value of type 'Vector2'.` |
| `null-set-untyped` | 4.4, 4.6, 4.7, 4.8 | `Invalid assignment of property or key 'position' with value of type 'Vector2' on a base object of type 'Nil'.` |
| `null-from-cast` | 4.2 | `Invalid get index 'texture' (on base: 'Nil').` |
| `null-from-cast` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'texture' on a base object of type 'Nil'.` |
| `null-onready` | 4.2 | `Node not found: "Label" (relative to "/root/Main").`<br>`Invalid set index 'text' (on base: 'null instance') with value of type 'String'.` |
| `null-onready` | 4.4, 4.6, 4.7, 4.8 | `Node not found: "Label" (relative to "/root/Main").`<br>`Invalid assignment of property or key 'text' with value of type 'String' on a base object of type 'null instance'.` |
| `instantiate-null` | 4.2, 4.4 | `Cannot open file 'res://nope.tscn'.`<br>`Failed loading resource: res://nope.tscn. Make sure resources have been imported by opening the project in the editor at least once.`<br>`Attempt to call function 'instantiate' in base 'null instance' on a null instance.` |
| `instantiate-null` | 4.6, 4.7, 4.8 | `Cannot open file 'res://nope.tscn'.`<br>`Failed loading resource: res://nope.tscn.`<br>`Attempt to call function 'instantiate' in base 'null instance' on a null instance.` |
| `texture-null-use` | 4.2, 4.4 | `Resource file not found: res://nope.png (expected type: )`<br>`Attempt to call function 'get_size' in base 'null instance' on a null instance.` |
| `texture-null-use` | 4.6, 4.7, 4.8 | `Resource file not found: res://nope.png (expected type: unknown)`<br>`Attempt to call function 'get_size' in base 'null instance' on a null instance.` |
| `no-property` | 4.2 | `Invalid get index 'nope' (on base: 'Node2D').` |
| `no-property` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'nope' on a base object of type 'Node2D'.` |
| `no-property-set` | 4.2 | `Invalid set index 'nope' (on base: 'Node2D') with value of type 'int'.` |
| `no-property-set` | 4.4, 4.6, 4.7, 4.8 | `Invalid assignment of property or key 'nope' with value of type 'int' on a base object of type 'Node2D'.` |
| `godot3-property` | 4.2 | `Invalid get index 'rect_position' (on base: 'Control').` |
| `godot3-property` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'rect_position' on a base object of type 'Control'.` |
| `no-property-script` | 4.2 | `Invalid get index 'speed' (on base: 'Node (helper.gd)').` |
| `no-property-script` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'speed' on a base object of type 'Node (helper.gd)'.` |
| `dictionary-key` | 4.2 | `Invalid get index 'nope' (on base: 'Dictionary').` |
| `dictionary-key` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'nope' on a base object of type 'Dictionary'.` |
| `dictionary-key-dot` | 4.2 | `Invalid get index 'nope' (on base: 'Dictionary').` |
| `dictionary-key-dot` | 4.4, 4.6, 4.7, 4.8 | `Invalid access to property or key 'nope' on a base object of type 'Dictionary'.` |
| `array-index` | 4.2 | `Invalid get index '5' (on base: 'Array').` |
| `array-index` | 4.4, 4.6, 4.7, 4.8 | `Invalid access of index '5' on a base object of type: 'Array'.` |
| `array-negative` | 4.2 | `Invalid get index '-5' (on base: 'Array').` |
| `array-negative` | 4.4, 4.6, 4.7, 4.8 | `Invalid access of index '-5' on a base object of type: 'Array'.` |
| `packed-index` | 4.2 | `Invalid get index '5' (on base: 'PackedInt32Array').` |
| `packed-index` | 4.4, 4.6, 4.7, 4.8 | `Invalid access of index '5' on a base object of type: 'PackedInt32Array'.` |
| `string-index` | 4.2 | `Invalid get index '5' (on base: 'String').` |
| `string-index` | 4.4, 4.6, 4.7, 4.8 | `Invalid access of index '5' on a base object of type: 'String'.` |
| `format-count` | 4.2 | `not enough arguments for format string` |
| `format-count` | 4.4, 4.6, 4.7, 4.8 | `String formatting error: not enough arguments for format string.` |
| `format-extra` | 4.2 | `not all arguments converted during string formatting` |
| `format-extra` | 4.4, 4.6, 4.7, 4.8 | `String formatting error: not all arguments converted during string formatting.` |
| `return-type` | 4.2 | `Trying to return value of type "String" from a function which the return type is "int".` |
| `return-type` | 4.4, 4.6 | `Trying to return value of type "String" from a function whose return type is "int".` |
| `return-type` | 4.7, 4.8 | `Trying to return a value of type "String" from a function whose return type is "int".` |
| `typed-array` | 4.2, 4.4, 4.6, 4.7 | `Attempted to push_back a variable of type 'String' into a TypedArray of type 'int'.`<br>`Condition "!_p->typed.validate(value, "push_back")" is true.` |
| `typed-array` | 4.8 | `Attempted to push_back a variable of type 'String' into a TypedArray of incompatible type 'int'.`<br>`Parameter "value" is null.` |
| `argument-count-dynamic` | 4.2, 4.4 | `Invalid call to function 'g (via call)' in base 'Node (case.gd)'. Expected 1 arguments.` |
| `argument-count-dynamic` | 4.6, 4.7, 4.8 | `Invalid call to function 'g (via call)' in base 'Node (case.gd)'. Expected 1 argument(s).` |
| `remove-child-stranger` | 4.2, 4.4, 4.6, 4.7 | `Condition "p_child->data.parent != this" is true.` |
| `remove-child-stranger` | 4.8 | `Condition "child->data.parent != this" is true.` |
| `timer-not-in-tree` | 4.2, 4.4 | `Timer was not added to the SceneTree. Either add it or set autostart to true.` |
| `timer-not-in-tree` | 4.6, 4.7, 4.8 | `Unable to start the timer because it's not inside the scene tree. Either add it or set autostart to true.` |
| `animation-missing` | 4.2 | `Animation not found: nope.` |
| `animation-missing` | 4.4, 4.6, 4.7, 4.8 | `Animation not found: "nope".`<br>`Animation not found: nope.` |
| `signal-arity-fewer` | 4.2, 4.4 | `Error calling from signal 'body_entered' to callable: 'Node(case.gd)::_h': Method expected 0 arguments, but called with 1.` |
| `signal-arity-fewer` | 4.6, 4.7, 4.8 | `Error calling from signal 'body_entered' to callable: 'Node(case.gd)::_h': Method expected 0 argument(s), but called with 1.` |
| `signal-arity-more` | 4.2, 4.4 | `Error calling from signal 'timeout' to callable: 'Node(case.gd)::_h': Method expected 2 arguments, but called with 0.` |
| `signal-arity-more` | 4.6, 4.7, 4.8 | `Error calling from signal 'timeout' to callable: 'Node(case.gd)::_h': Method expected 2 argument(s), but called with 0.` |
| `custom-signal-arity` | 4.2, 4.4 | `Error calling from signal 'hit' to callable: 'Node(case.gd)::_h': Method expected 0 arguments, but called with 1.` |
| `custom-signal-arity` | 4.6, 4.7, 4.8 | `Error calling from signal 'hit' to callable: 'Node(case.gd)::_h': Method expected 0 argument(s), but called with 1.` |
| `load-missing` | 4.2, 4.4 | `Resource file not found: res://nope.png (expected type: )` |
| `load-missing` | 4.6, 4.7, 4.8 | `Resource file not found: res://nope.png (expected type: unknown)` |
| `load-not-imported` | 4.2, 4.4 | `No loader found for resource: res://pic.png (expected type: )` |
| `load-not-imported` | 4.6, 4.7, 4.8 | `No loader found for resource: res://pic.png (expected type: unknown)` |
| `parse-no-colon` | 4.2, 4.4 | `Parse Error: Expected ":" after function declaration.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-no-colon` | 4.6, 4.7, 4.8 | `Parse Error: Unexpected "Indent" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-if-no-colon` | 4.2, 4.4, 4.6, 4.7 | `Parse Error: Expected ":" after "if" condition.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-if-no-colon` | 4.8 | `Parse Error: Expected ":" after "if" condition, found "Newline" instead.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-class-body` | 4.2 | `Parse Error: Unexpected "Identifier" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-class-body` | 4.4, 4.6, 4.7, 4.8 | `Parse Error: Unexpected identifier "print" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-statement-top` | 4.2 | `Parse Error: Unexpected "Identifier" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-statement-top` | 4.4, 4.6, 4.7, 4.8 | `Parse Error: Unexpected identifier "x" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-export-old` | 4.2 | `Parse Error: Unexpected "Identifier" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-export-old` | 4.4 | `Parse Error: Unexpected identifier "export" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-export-old` | 4.6, 4.7, 4.8 | `Parse Error: The "export" keyword was removed in Godot 4. Use an export annotation ("@export", "@export_range", etc.) instead.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-onready-old` | 4.2 | `Parse Error: Unexpected "Identifier" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-onready-old` | 4.4 | `Parse Error: Unexpected identifier "onready" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-onready-old` | 4.6, 4.7, 4.8 | `Parse Error: The "onready" keyword was removed in Godot 4. Use the "@onready" annotation instead.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-tool-old` | 4.2 | `Parse Error: Unexpected "Identifier" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-tool-old` | 4.4 | `Parse Error: Unexpected identifier "tool" in class body.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-tool-old` | 4.6, 4.7, 4.8 | `Parse Error: The "tool" keyword was removed in Godot 4. Use the "@tool" annotation instead.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-non-static` | 4.2 | `Parse Error: Cannot call non-static function "g()" from static function "f()".`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-non-static` | 4.4, 4.6, 4.7, 4.8 | `Parse Error: Cannot call non-static function "g()" from the static function "f()".`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-function-builtin` | 4.2 | `Parse Error: Cannot find constant "nope_static" on base "Vector2".`<br>`Parse Error: Function "nope_static()" not found in base Vector2.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-function-builtin` | 4.4, 4.6, 4.7, 4.8 | `Parse Error: Cannot find member "nope_static" in base "Vector2".`<br>`Parse Error: Function "nope_static()" not found in base Vector2.`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-member` | 4.2 | `Parse Error: Cannot find property "nope_member" on base "Vector2".`<br>`Parse Error: Cannot find member "nope_member" in base "Vector2".`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-member` | 4.4, 4.6, 4.7, 4.8 | `Parse Error: Cannot find member "nope_member" in base "Vector2".`<br>`Parse Error: Cannot find member "nope_member" in base "Vector2".`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-node-default` | 4.2, 4.4 | `Parse Error: The default value is using "$" which won't return nodes in the scene tree before "_ready()" is called. Use the "@onready" annotation to solve this. (Warning treated as error.)`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `parse-node-default` | 4.6, 4.7, 4.8 | `Parse Error: The default value uses "$" which won't return nodes in the scene tree before "_ready()" is called. Use the "@onready" annotation to solve this. (Warning treated as error.)`<br>`Failed to load script "res://case.gd" with error "Parse error".` |
| `exit` | 4.2 | `1 RID allocations of type 'P11GodotArea2D' were leaked at exit.`<br>`9 RIDs of type "CanvasItem" were leaked.`<br>`ObjectDB instances leaked at exit (run with --verbose for details).`<br>`Resources still in use at exit (run with --verbose for details).` |
| `exit` | 4.4 | `1 RID allocations of type 'P11GodotArea2D' were leaked at exit.`<br>`9 RIDs of type "CanvasItem" were leaked.`<br>`ObjectDB instances leaked at exit (run with --verbose for details).`<br>`2 resources still in use at exit (run with --verbose for details).` |
| `exit` | 4.6 | `9 RIDs of type "CanvasItem" were leaked.`<br>`ObjectDB instances leaked at exit (run with --verbose for details).`<br>`1 resources still in use at exit (run with --verbose for details).`<br>`1 RID allocations of type 'P11GodotArea2D' were leaked at exit.` |
| `exit` | 4.7 | `9 RIDs of type "CanvasItem" were leaked.`<br>`27 ObjectDB instances were leaked at exit (run with `--verbose` for details).`<br>`1 resources still in use at exit (run with --verbose for details).`<br>`1 RID allocations of type 'P11GodotArea2D' were leaked at exit.` |
| `exit` | 4.8 | `9 RIDs of type "CanvasItem" were leaked.`<br>`25 ObjectDB instances were leaked at exit (run with `--verbose` for details).`<br>`1 RID allocations of type 'P11GodotArea2D' were leaked at exit.` |

## Adding a message

1. Add a case to `tests/fixtures/runtime-messages.mjs`: a script, the kinds it must decode to, and the engines whose wording makes another set.
2. Add an entry to `skills/unslop-godot/scripts/lib/decode/catalog.mjs` with the wordings you saw, a sentence for `means`, and the causes and fixes. `tests/decode.test.mjs` checks that every pattern of the entry captures each word you put in `{braces}`.
3. Record what each engine says, one engine at a time: `node tools/runtime-messages.mjs --godot 4.7 --write`. Read each line it printed before you keep it.
4. `node tools/runtime-messages.mjs --table` prints the tables, and the test holds this page to them.

Do not write a case that makes the engine crash. On macOS a crashed launch makes every later launch of Godot show a dialog.
