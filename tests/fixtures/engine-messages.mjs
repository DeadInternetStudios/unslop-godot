// One small file for each message the check knows by its text (engine/messages.mjs), and what
// the engine prints for it. docs/phase0.md section 3g is this list as a table.
//
//   id       names the case
//   file     the file the engine loads (a script or a scene, in a project of its own)
//   source   its text
//   rule     the rule the message belongs to, or null when it belongs to none
//   facts    true when the facts decide it: a Godot 3 name gives V001 to V006, a name newer than the
//            project's version V010, one gone by it V011, and a made-up name A001 (as here)
//   example  the message as Godot 4.7.2 prints it, the text the table shows
//   line     the line the engine names (null for a scene, which has none)
//   earliest the first line an engine names: Godot 4.4 and 4.6 name the last line with code before an indentation fault
//   also     more files the case needs, by name
//   setAside true when the check sets the message aside on purpose (a name from [autoload]) and never shows it
//
// `tools/engine-messages.mjs` runs every case on the engines it finds and prints what each says.
// `tests/engine-messages.test.mjs` holds this list to the pattern table and, with an engine
// (UNSLOP_ENGINE_TESTS), to what that engine prints.

const TAB = '\t';

/** The project every case runs in. It has one autoload, GameState, which script mode does not start. */
export const PROJECT_GODOT = 'config_version=5\n\n[application]\n\nconfig/name="messages"\n\n[autoload]\n\nGameState="*res://game_state.gd"\n';
export const PROJECT_FILES = { 'game_state.gd': 'extends Node\n\nfunc start() -> void:\n\tpass\n' };

export const CASES = [
  {
    id: 'infer-no-type',
    file: 'infer_no_type.gd',
    source: `extends Node\n\n\nfunc f() -> void:\n${TAB}var data = {"a": 1}\n${TAB}var x := data["a"]\n${TAB}print(x)\n`,
    rule: 'T001',
    line: 6,
    example: 'Cannot infer the type of "x" variable because the value doesn\'t have a set type.',
  },
  {
    id: 'infer-variant',
    file: 'infer_variant.gd',
    source: `extends Node\n\n\nfunc f() -> void:\n${TAB}var v: Variant = 1\n${TAB}var x := v\n${TAB}print(x)\n`,
    rule: 'T001',
    line: 6,
    example: 'The variable type is being inferred from a Variant value, so it will be typed as Variant. (Warning treated as error.)',
  },
  {
    id: 'indent-mixed',
    file: 'indent_mixed.gd',
    source: `extends Node\n\n\nfunc f() -> void:\n${TAB}  print(1)\n`,
    rule: 'T013',
    line: 5,
    earliest: 4,
    example: 'Mixed use of tabs and spaces for indentation.',
  },
  {
    id: 'indent-spaces',
    file: 'indent_spaces.gd',
    source: `extends Node\n\n\nfunc f() -> void:\n${TAB}print(1)\n\n\nfunc g() -> void:\n    print(2)\n`,
    rule: 'T013',
    line: 9,
    earliest: 8,
    example: 'Used space character for indentation instead of tab as used before in the file.',
  },
  {
    id: 'indent-after-blank',
    file: 'indent_after_blank.gd',
    source: `extends Node\n\n\nfunc f() -> void:\n${TAB}print(1)\n\n    print(2)\n`,
    rule: 'T013',
    line: 7,
    earliest: 5,
    example: 'Used space character for indentation instead of tab as used before in the file.',
  },
  {
    id: 'signature',
    file: 'signature.gd',
    source: `extends Node\n\n\nfunc _ready(delta):\n${TAB}pass\n`,
    rule: 'T012',
    line: 4,
    example: 'The function signature doesn\'t match the parent. Parent signature is "_ready() -> void".',
  },
  {
    id: 'move-and-slide',
    file: 'move_and_slide.gd',
    source: `extends CharacterBody2D\n\n\nfunc _physics_process(_delta: float) -> void:\n${TAB}move_and_slide(velocity)\n`,
    rule: 'V005',
    line: 5,
    example: 'Too many arguments for "move_and_slide()" call. Expected at most 0 but received 1.',
  },
  {
    id: 'arguments',
    file: 'arguments.gd',
    source: `extends Node\n\n\nfunc helper(a, b):\n${TAB}return a + b\n\n\nfunc f():\n${TAB}return helper(1)\n`,
    rule: 'A002',
    line: 9,
    example: 'Too few arguments for "helper()" call. Expected at least 2 but received 1.',
  },
  {
    id: 'node-default',
    file: 'node_default.gd',
    source: 'extends Node\n\nvar label = $Label\n',
    rule: 'T003',
    line: 3,
    example: 'The default value uses "$" which won\'t return nodes in the scene tree before "_ready()" is called. Use the "@onready" annotation to solve this. (Warning treated as error.)',
  },
  {
    id: 'onready-export',
    file: 'onready_export.gd',
    source: 'extends Node\n\n@export @onready var speed: int = 5\n',
    rule: 'T004',
    line: 3,
    example: '"@onready" will set the default value after "@export" takes effect and will override it. (Warning treated as error.)',
  },
  {
    id: 'member-redefined',
    file: 'member_redefined.gd',
    source: 'extends Node2D\n\nvar position = Vector2.ZERO\n',
    rule: 'T009',
    line: 3,
    example: 'Member "position" redefined (original in native class \'Node2D\')',
  },
  {
    id: 'member-redefined-script',
    file: 'member_redefined_script.gd',
    source: 'extends "res://member_base.gd"\n\nvar speed = 2\n',
    also: { 'member_base.gd': 'extends Node\n\nvar speed = 1\n' },
    rule: 'T009',
    line: 3,
    example: 'The member "speed" already exists in parent class res://member_base.gd.',
  },
  {
    id: 'native-override',
    file: 'native_override.gd',
    source: `extends Node\n\n\nfunc get_name():\n${TAB}return "x"\n`,
    rule: 'T019',
    line: 4,
    example: 'The method "get_name()" overrides a method from native class "Node". This won\'t be called by the engine and may not work as expected. (Warning treated as error.)',
  },
  {
    id: 'not-declared',
    file: 'not_declared.gd',
    source: `extends Node\n\n\nfunc f():\n${TAB}return nope_name\n`,
    rule: 'A001',
    facts: true,
    line: 5,
    example: 'Identifier "nope_name" not declared in the current scope.',
  },
  {
    id: 'autoload',
    file: 'autoload.gd',
    source: `extends Node\n\n\nfunc f():\n${TAB}GameState.start()\n`,
    rule: 'A001',
    facts: true,
    line: 5,
    setAside: true,
    example: 'Compile Error: Identifier not found: GameState',
  },
  {
    id: 'function',
    file: 'function.gd',
    source: `extends Node\n\n\nfunc f():\n${TAB}nope_function()\n`,
    rule: 'A001',
    facts: true,
    line: 5,
    example: 'Function "nope_function()" not found in base self.',
  },
  {
    id: 'static-native',
    file: 'static_native.gd',
    source: `extends Node\n\n\nfunc f():\n${TAB}Node.nope_static()\n`,
    rule: 'A001',
    facts: true,
    line: 5,
    example: 'Static function "nope_static()" not found in base "GDScriptNativeClass".',
  },
  {
    id: 'static-script',
    file: 'static_script.gd',
    source: `extends Node\n\nconst Base = preload("res://static_base.gd")\n\n\nfunc f():\n${TAB}Base.nope()\n`,
    also: { 'static_base.gd': 'extends Node\n\nstatic func ok() -> void:\n\tpass\n' },
    rule: 'A001',
    facts: true,
    line: 7,
    example: 'Static function "nope()" not found in base "res://static_base.gd".',
  },
  {
    id: 'static-builtin',
    file: 'static_builtin.gd',
    source: `extends Node\n\n\nfunc f():\n${TAB}Vector2.nope_static()\n`,
    rule: 'A001',
    facts: true,
    line: 5,
    example: 'Function "nope_static()" not found in base Vector2.',
  },
  {
    id: 'member',
    file: 'member.gd',
    source: `extends Node\n\n\nfunc f():\n${TAB}var v := Vector2.ZERO\n${TAB}return v.nope_member\n`,
    rule: 'A001',
    facts: true,
    line: 6,
    example: 'Cannot find member "nope_member" in base "Vector2".',
  },
  {
    id: 'type',
    file: 'type.gd',
    source: 'extends Node\n\nvar a: NopeType\n',
    rule: null,
    facts: true,
    line: 3,
    example: 'Could not find type "NopeType" in the current scope.',
  },
  {
    id: 'base-class',
    file: 'base_class.gd',
    source: 'extends NopeBase\n',
    rule: null,
    facts: true,
    line: 1,
    example: 'Could not find base class "NopeBase".',
  },
  {
    id: 'preload',
    file: 'preload.gd',
    source: 'extends Node\n\nconst A = preload("res://nope.gd")\n',
    rule: 'R012',
    line: 3,
    example: 'Preload file "res://nope.gd" does not exist.',
  },
  {
    id: 'scene-file',
    file: 'scene_file.tscn',
    source: '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Texture2D" path="res://missing.png" id="1_a"]\n\n[node name="Root" type="Sprite2D"]\ntexture = ExtResource("1_a")\n',
    rule: 'F002',
    line: null,
    example: 'Resource file not found: res://missing.png (expected type: Texture2D)',
  },
  {
    id: 'scene-parent',
    file: 'scene_parent.tscn',
    source: '[gd_scene format=3]\n\n[node name="Root" type="Node2D"]\n\n[node name="Child" type="Node2D" parent="Ghost"]\n',
    rule: 'F001',
    line: null,
    example: "Parent path './Ghost' for node 'Child' has vanished when instantiating: 'res://scene_parent.tscn'.",
  },
  {
    id: 'scene-class',
    file: 'scene_class.tscn',
    source: '[gd_scene format=3]\n\n[node name="Root" type="NoSuchClass"]\n',
    rule: 'V008',
    line: null,
    example: 'Node Root of type NoSuchClass cannot be created. A placeholder will be created instead.',
  },
];

/** The messages that only appear when a node runs (a path that matches nothing, an action that does not exist). tools/probes/scene-messages.gd prints them. */
export const RUNTIME_EXAMPLES = [
  { rule: 'R003', example: 'Node not found: "Missing" (relative to "/root/Main").' },
  { rule: 'R002', example: 'The InputMap action "nope" doesn\'t exist.' },
];
