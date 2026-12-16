// One small script for each message of the engine that the decoder explains (decode/catalog.mjs), and
// what the decoder must make of what the engines print for it.
//
//   id       names the case; the script is case_<id>.gd
//   body     the lines of func f(), which the probe calls on a node that has the script
//   source   the whole file, when the case is a mistake in the script's own text
//   extra    members the script has besides f()
//   files    other files the case needs, by name
//   frames   physics frames to wait after f()
//   kinds    the kinds of message (decode/catalog.mjs) the engines' output decodes to, as a set
//   differs  the engines whose wording makes another set, by minor version ("4.2")
//   silent   true when the engine prints nothing: the decoder cannot explain what is not said
//
// `tools/runtime-messages.mjs` runs every case on the engines it finds and records what each said in
// runtime-said.json. `tests/decode.test.mjs` decodes those lines and holds the kinds to this list. With an
// engine (UNSLOP_ENGINE_TESTS), `tests/runtime-messages.test.mjs` runs the cases again and holds what
// the engine says to the record. docs/runtime-messages.md is the record as tables.

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Files that more than one case loads. */
export const FILES = {
  'helper.gd': 'extends Node\nfunc ok():\n\tpass\n',
  'sprite_script.gd': 'extends Sprite2D\n',
};

const LOAD_FAILED = 'script-load-failed';

export const CASES = [
  // a value that is null
  { id: 'null-call-untyped', body: 'var x = null\nx.foo()', kinds: ['null-value'] },
  { id: 'null-call-typed', body: 'var n: Node = null\nn.queue_free()', kinds: ['null-value'] },
  { id: 'null-call-from-get-node', body: 'var n = get_node_or_null("Missing")\nn.hide()', kinds: ['null-value'] },
  { id: 'null-get-untyped', body: 'var x = null\nreturn x.position', kinds: ['null-value'] },
  { id: 'null-get-typed', body: 'var n: Node2D = null\nreturn n.position', kinds: ['null-value'] },
  { id: 'null-set-untyped', body: 'var x = null\nx.position = Vector2.ZERO', kinds: ['null-value'] },
  { id: 'null-from-cast', body: 'var n = Node.new()\nvar s = n as Sprite2D\nreturn s.texture', kinds: ['null-value'] },
  { id: 'null-file', body: 'var f = FileAccess.open("res://nope.txt", FileAccess.READ)\nreturn f.get_as_text()', kinds: ['null-value'] },
  { id: 'null-onready', source: 'extends Node\n@onready var label = $Label\nfunc f():\n\tlabel.text = "hi"\n', kinds: ['node-missing', 'null-value'] },
  { id: 'operands-null', body: 'var a = null\nreturn a + 1', kinds: ['null-value'] },
  { id: 'dir-missing', body: 'var d = DirAccess.open("res://nope")\nreturn d.get_files()', kinds: ['null-value'] },
  { id: 'get-tree-null', body: 'var n = Node.new()\nn.get_tree().quit()', kinds: ['not-in-tree', 'null-value'] },
  { id: 'instantiate-null', body: 'var p = load("res://nope.tscn")\nreturn p.instantiate()', kinds: ['resource-missing', 'null-value'] },
  { id: 'texture-null-use', body: 'var s = Sprite2D.new()\ns.texture = load("res://nope.png")\nreturn s.texture.get_size()', kinds: ['resource-missing', 'null-value'] },

  // a member that is not there
  { id: 'no-method', body: 'var n = Node2D.new()\nn.nope()', kinds: ['no-such-method'] },
  { id: 'godot3-method', body: 'var p = PackedScene.new()\nreturn p.instance()', kinds: ['no-such-method'] },
  { id: 'no-method-script', body: 'var n = Node.new()\nn.set_script(load("res://helper.gd"))\nn.missing_func()', kinds: ['no-such-method'] },
  { id: 'no-property', body: 'var n = Node2D.new()\nreturn n.nope', kinds: ['no-such-property'] },
  { id: 'no-property-set', body: 'var n = Node2D.new()\nn.nope = 1', kinds: ['no-such-property'] },
  { id: 'godot3-property', body: 'var c = Control.new()\nreturn c.rect_position', kinds: ['no-such-property'] },
  { id: 'no-property-script', body: 'var n = Node.new()\nn.set_script(load("res://helper.gd"))\nreturn n.speed', kinds: ['no-such-property'] },
  { id: 'dictionary-key', body: 'var d = {}\nreturn d["nope"]', kinds: ['missing-dictionary-key'] },
  { id: 'dictionary-key-dot', body: 'var d = {}\nreturn d.nope', kinds: ['missing-dictionary-key'] },

  // lists, numbers, text
  { id: 'array-index', body: 'var a = [1, 2]\nreturn a[5]', kinds: ['index-out-of-range'] },
  { id: 'array-negative', body: 'var a = [1, 2]\nreturn a[-5]', kinds: ['index-out-of-range'] },
  { id: 'packed-index', body: 'var a = PackedInt32Array([1, 2])\nreturn a[5]', kinds: ['index-out-of-range'] },
  { id: 'string-index', body: 'var s = "ab"\nreturn s[5]', kinds: ['index-out-of-range'] },
  { id: 'array-front-empty', body: 'var a = []\nreturn a.front()', kinds: ['empty-array'] },
  { id: 'array-pop-empty', body: 'var a = []\nreturn a.pop_back()', kinds: [], silent: true },
  { id: 'operands-string-int', body: 'var a = "x"\nreturn a + 1', kinds: ['operand-types'] },
  { id: 'operands-vector-int', body: 'var v = Vector2.ZERO\nreturn v + 1', kinds: ['operand-types'] },
  { id: 'operands-compare', body: 'var a = "x"\nreturn a < 1', kinds: ['operand-types'] },
  { id: 'divide-by-zero', body: 'var z = 0\nreturn 1 / z', kinds: ['divide-by-zero'] },
  { id: 'modulo-zero', body: 'var z = 0\nreturn 1 % z', kinds: ['divide-by-zero'] },
  { id: 'format-count', body: 'return "%d %d" % [1]', kinds: ['string-format'] },
  { id: 'format-type', body: 'var s = "a"\nreturn "%d" % s', kinds: ['string-format'] },
  { id: 'format-extra', body: 'return "%d" % [1, 2]', kinds: ['string-format'] },
  { id: 'json-parse', body: 'return JSON.parse_string("{bad")', kinds: ['json-parse-failed'] },

  // types and arguments met while the game runs
  { id: 'assign-type', body: 'var v = "a"\nvar x: int = v\nreturn x', kinds: ['wrong-value-type'] },
  { id: 'return-type', extra: 'func g() -> int:\n\tvar v = "a"\n\treturn v\n', body: 'return g()', kinds: ['wrong-value-type'] },
  { id: 'typed-array', body: 'var a: Array[int] = []\na.append("x")', kinds: ['wrong-value-type', 'typed-array-check'], differs: { '4.8': ['wrong-value-type', 'engine-null-parameter'] } },
  { id: 'argument-count-dynamic', extra: 'func g(x):\n\treturn x\n', body: 'return call("g", 1, 2)', kinds: ['wrong-argument-count'] },

  // nodes and the scene tree
  { id: 'node-not-found', body: 'return get_node("Missing")', kinds: ['node-missing'] },
  { id: 'dollar-path', body: 'return $Missing', kinds: ['node-missing'] },
  { id: 'unique-name-missing', body: 'return get_node("%Missing")', kinds: ['node-missing'] },
  { id: 'node-not-found-init', source: 'extends Node\nfunc _init():\n\tvar x = $Label\n', kinds: ['node-missing'] },
  { id: 'add-child-twice', body: 'var a = Node.new()\nvar b = Node.new()\nvar c = Node.new()\na.add_child(b)\nc.add_child(b)', kinds: ['add-child-conflict'] },
  { id: 'add-child-self', body: 'add_child(self)', kinds: ['add-child-conflict'] },
  { id: 'remove-child-stranger', body: 'var a = Node.new()\nvar b = Node.new()\na.remove_child(b)', kinds: ['remove-child-stranger'] },
  { id: 'timer-not-in-tree', body: 'var t = Timer.new()\nt.start()', kinds: ['not-in-tree'] },
  { id: 'set-script-wrong-base', body: 'var n = Node2D.new()\nn.set_script(load("res://sprite_script.gd"))', kinds: ['wrong-script-base'] },
  { id: 'change-scene-null', body: 'get_tree().change_scene_to_packed(null)', kinds: ['change-scene-null'] },
  { id: 'input-action-missing', body: 'return Input.is_action_pressed("nope")', kinds: ['input-action-missing'] },
  { id: 'animation-missing', body: 'var ap = AnimationPlayer.new()\nadd_child(ap)\nap.play("nope")', kinds: ['animation-missing'] },
  { id: 'tween-bad-property', frames: 12, body: 'var n = Node2D.new()\nadd_child(n)\nvar t = create_tween()\nt.tween_property(n, "nope", 1.0, 0.1)', kinds: ['tween-property-missing', 'tween-empty'] },

  // signals
  { id: 'connect-missing-signal', body: 'var n = Node.new()\nn.connect("nope", func(): pass)', kinds: ['signal-missing'] },
  { id: 'connect-twice', extra: 'func _h():\n\tpass\n', body: 'var n = Node.new()\nn.connect("ready", _h)\nn.connect("ready", _h)', kinds: ['signal-twice'] },
  { id: 'signal-arity-fewer', extra: 'func _h():\n\tpass\n', body: 'var a = Area2D.new()\na.connect("body_entered", _h)\na.body_entered.emit(self)', kinds: ['signal-arity'] },
  { id: 'signal-arity-more', extra: 'func _h(a, b):\n\tpass\n', body: 'var t = Timer.new()\nt.timeout.connect(_h)\nt.timeout.emit()', kinds: ['signal-arity'] },
  { id: 'custom-signal-arity', extra: 'signal hit(amount)\nfunc _h():\n\tpass\n', body: 'hit.connect(_h)\nhit.emit(3)', kinds: ['signal-arity'] },
  { id: 'emit-too-few', extra: 'signal hit(amount)\n', body: 'hit.emit()', kinds: [], silent: true },
  { id: 'emit-missing-signal', body: 'var n = Node.new()\nn.emit_signal("nope")', kinds: [], silent: true },
  {
    id: 'flush-monitoring', frames: 4, kinds: ['blocked-during-physics'],
    extra: 'var area: Area2D\nvar body: RigidBody2D\nfunc _on_body(_b):\n\tarea.monitoring = false\n\tarea.get_node("Shape").disabled = true\n',
    body: 'area = Area2D.new()\nvar shape = CollisionShape2D.new()\nshape.name = "Shape"\nshape.shape = RectangleShape2D.new()\narea.add_child(shape)\narea.body_entered.connect(_on_body)\nadd_child(area)\nbody = RigidBody2D.new()\nvar bshape = CollisionShape2D.new()\nbshape.shape = RectangleShape2D.new()\nbody.add_child(bshape)\nadd_child(body)',
  },

  { id: 'godot3-scene-change', body: 'get_tree().change_scene("res://nope.tscn")', kinds: ['no-such-method'] },

  // files
  { id: 'load-missing', body: 'return load("res://nope.png")', kinds: ['resource-missing'] },
  { id: 'load-not-imported', files: { 'pic.png': PNG }, body: 'return load("res://pic.png")', kinds: ['resource-not-imported'] },

  // the script's own text, which Godot reads when it loads the script
  { id: 'godot3-static', source: 'extends Node\nfunc f():\n\treturn OS.get_ticks_msec()\n', kinds: ['function-not-found', LOAD_FAILED] },
  { id: 'convert-argument', body: 'var v = Vector2(1, 2)\nreturn v.distance_to("a")', kinds: ['typed-value-mismatch', LOAD_FAILED] },
  { id: 'argument-count-static', source: 'extends Node\nfunc g(x):\n\treturn x\nfunc f():\n\treturn g()\n', kinds: ['static-argument-count', LOAD_FAILED] },
  { id: 'preload-missing', source: 'extends Node\nvar t = preload("res://nope.png")\n', kinds: ['preload-missing', LOAD_FAILED] },
  { id: 'parse-indent-mixed', source: 'extends Node\nfunc f():\n\tvar a = 1\n        var b = 2\n', kinds: ['mixed-indentation', LOAD_FAILED] },
  { id: 'parse-unindent', source: 'extends Node\nfunc f():\n\t\tvar a = 1\n\tvar b = 2\n', kinds: ['bad-indentation', LOAD_FAILED] },
  { id: 'parse-no-block', source: 'extends Node\nfunc f():\nvar a = 1\n', kinds: ['bad-indentation', LOAD_FAILED] },
  { id: 'parse-no-colon', source: 'extends Node\nfunc f()\n\tpass\n', kinds: ['unexpected-in-class-body', LOAD_FAILED], differs: { '4.2': ['missing-colon', LOAD_FAILED], '4.3': ['missing-colon', LOAD_FAILED], '4.4': ['missing-colon', LOAD_FAILED] } },
  { id: 'parse-if-no-colon', source: 'extends Node\nfunc f():\n\tif true\n\t\tpass\n', kinds: ['missing-colon', LOAD_FAILED] },
  { id: 'parse-class-body', source: 'extends Node\nprint("hi")\n', kinds: ['unexpected-in-class-body', LOAD_FAILED] },
  { id: 'parse-statement-top', source: 'extends Node\nvar x = 1\nx = 2\n', kinds: ['unexpected-in-class-body', LOAD_FAILED] },
  { id: 'parse-export-old', source: 'extends Node\nexport var speed = 5\n', kinds: ['godot3-keyword', LOAD_FAILED], differs: { '4.2': ['unexpected-in-class-body', LOAD_FAILED], '4.3': ['unexpected-in-class-body', LOAD_FAILED] } },
  { id: 'parse-onready-old', source: 'extends Node\nonready var n = $N\n', kinds: ['godot3-keyword', LOAD_FAILED], differs: { '4.2': ['unexpected-in-class-body', LOAD_FAILED], '4.3': ['unexpected-in-class-body', LOAD_FAILED] } },
  { id: 'parse-tool-old', source: 'tool\nextends Node\n', kinds: ['godot3-keyword', LOAD_FAILED], differs: { '4.2': ['unexpected-in-class-body', LOAD_FAILED], '4.3': ['unexpected-in-class-body', LOAD_FAILED] } },
  { id: 'parse-yield', source: 'extends Node\nfunc f():\n\tyield(get_tree().create_timer(1), "timeout")\n', kinds: ['godot3-keyword', LOAD_FAILED] },
  { id: 'parse-setget-old', source: 'extends Node\nvar x = 1 setget set_x\n', kinds: ['unexpected-after-statement', LOAD_FAILED] },
  { id: 'parse-connect-old', source: 'extends Node\nfunc f():\n\tconnect("ready", self, "_on_ready")\n', kinds: ['godot3-connect', 'typed-value-mismatch', LOAD_FAILED] },
  { id: 'parse-const-assign', source: 'extends Node\nconst X = 1\nfunc f():\n\tX = 2\n', kinds: ['constant-assigned', LOAD_FAILED] },
  { id: 'parse-undeclared', source: 'extends Node\nfunc f():\n\treturn nope\n', kinds: ['identifier-not-declared', LOAD_FAILED] },
  { id: 'parse-unknown-type', source: 'extends Node\nvar x: Nope\n', kinds: ['type-not-found', LOAD_FAILED] },
  { id: 'parse-type-assign', source: 'extends Node\nfunc f():\n\tvar x: int = "a"\n', kinds: ['typed-value-mismatch', LOAD_FAILED] },
  { id: 'parse-return-void', source: 'extends Node\nfunc f() -> void:\n\treturn 1\n', kinds: ['void-or-missing-return', LOAD_FAILED] },
  { id: 'parse-return-missing', source: 'extends Node\nfunc f() -> int:\n\tpass\n', kinds: ['void-or-missing-return', LOAD_FAILED] },
  { id: 'parse-duplicate-var', source: 'extends Node\nfunc f():\n\tvar a = 1\n\tvar a = 2\n', kinds: ['duplicate-name', LOAD_FAILED] },
  { id: 'parse-duplicate-func', source: 'extends Node\nfunc f():\n\tpass\nfunc f():\n\tpass\n', kinds: ['duplicate-name', LOAD_FAILED] },
  { id: 'parse-non-static', source: 'extends Node\nfunc g():\n\tpass\nstatic func f():\n\tg()\n', kinds: ['non-static-call', LOAD_FAILED] },
  { id: 'parse-class-instance', source: 'extends Node\nfunc f():\n\treturn Node.get_name()\n', kinds: ['non-static-call', LOAD_FAILED] },
  { id: 'parse-unclosed', source: 'extends Node\nfunc f():\n\tprint("a"\n', kinds: ['unclosed-bracket', LOAD_FAILED] },
  { id: 'parse-ternary-old', source: 'extends Node\nfunc f():\n\tvar a = 1 if true\n', kinds: ['ternary-without-else', LOAD_FAILED] },
  { id: 'parse-str-int', source: 'extends Node\nfunc f():\n\tvar a = "x" + 1\n', kinds: ['operand-types', LOAD_FAILED] },
  { id: 'parse-base-class', source: 'extends KinematicBody2D\n', kinds: ['type-not-found', LOAD_FAILED] },

  // names, types and declarations, which Godot checks when it loads the script
  { id: 'parse-function-self', source: 'extends Node\nfunc f():\n\tnope_function()\n', kinds: ['function-not-found', LOAD_FAILED] },
  { id: 'parse-function-wrong-class', source: 'extends Node2D\nfunc _physics_process(_delta):\n\tmove_and_slide()\n', kinds: ['function-not-found', LOAD_FAILED] },
  { id: 'parse-function-builtin', source: 'extends Node\nfunc f():\n\tVector2.nope_static()\n', kinds: ['function-not-found', 'member-not-found', LOAD_FAILED] },
  { id: 'parse-function-script', source: 'extends Node\nconst Base = preload("res://case_static_base.gd")\nfunc f():\n\tBase.nope()\n', files: { 'case_static_base.gd': 'extends Node\nstatic func ok() -> void:\n\tpass\n' }, kinds: ['function-not-found', LOAD_FAILED] },
  { id: 'parse-member', source: 'extends Node\nfunc f():\n\tvar v := Vector2.ZERO\n\treturn v.nope_member\n', kinds: ['member-not-found', LOAD_FAILED] },
  { id: 'parse-infer', source: 'extends Node\nfunc f() -> void:\n\tvar data = {"a": 1}\n\tvar x := data["a"]\n\tprint(x)\n', kinds: ['infer-type-failed', LOAD_FAILED] },
  { id: 'parse-signature', source: 'extends Node\nfunc _ready(delta):\n\tpass\n', kinds: ['callback-signature', LOAD_FAILED] },
  { id: 'parse-node-default', source: 'extends Node\nvar label = $Label\n', kinds: ['node-in-default', LOAD_FAILED] },
  { id: 'parse-onready-export', source: 'extends Node\n@export @onready var speed: int = 5\n', kinds: ['onready-with-export', LOAD_FAILED] },
  { id: 'parse-member-redefined', source: 'extends Node2D\nvar position = Vector2.ZERO\n', kinds: ['member-already-exists', LOAD_FAILED] },
  { id: 'parse-member-inherited', source: 'extends "res://case_member_base.gd"\nvar speed = 2\n', files: { 'case_member_base.gd': 'extends Node\nvar speed = 1\n' }, kinds: ['member-already-exists', LOAD_FAILED] },
  { id: 'parse-native-override', source: 'extends Node\nfunc get_name():\n\treturn "x"\n', kinds: ['engine-method-override', LOAD_FAILED] },

  // scene files, which Godot reads when it makes the scene
  { id: 'scene-parent-missing', files: { 'case_scene_parent.tscn': '[gd_scene format=3]\n\n[node name="Root" type="Node2D"]\n\n[node name="Child" type="Node2D" parent="Ghost"]\n' }, body: 'var s = load("res://case_scene_parent.tscn")\nreturn s.instantiate()', kinds: ['scene-parent-missing'] },
  { id: 'scene-class-missing', files: { 'case_scene_class.tscn': '[gd_scene format=3]\n\n[node name="Root" type="NoSuchClass"]\n' }, body: 'var s = load("res://case_scene_class.tscn")\nreturn s.instantiate()', kinds: ['scene-class-missing'] },

  // warnings: a script that only has these loads without a word
  { id: 'warn-unused-var', source: 'extends Node\nfunc f():\n\tvar unused = 1\n', kinds: [], silent: true },
  { id: 'warn-shadow', source: 'extends Node\nvar speed = 1\nfunc f():\n\tvar speed = 2\n\treturn speed\n', kinds: [], silent: true },
  { id: 'warn-int-div', source: 'extends Node\nfunc f():\n\treturn 1 / 2\n', kinds: [], silent: true },
  { id: 'warn-unreachable', source: 'extends Node\nfunc f():\n\treturn 1\n\tprint("x")\n', kinds: [], silent: true },
  { id: 'warn-standalone', source: 'extends Node\nfunc f():\n\t1 + 2\n', kinds: [], silent: true },
];

/** What the engines print when the game quits, after the last case: not one case's, so it has an id of its own. */
export const EXIT_CASE = { id: 'exit', kinds: ['leaked-at-exit'] };

export const fileOf = (id) => `case_${id.replace(/-/g, '_')}.gd`;

export function scriptOf(c) {
  if (c.source) return c.source;
  return `extends Node\n${c.extra ?? ''}\nfunc f():\n${c.body.split('\n').map((l) => `\t${l}`).join('\n')}\n`;
}

/** The files of the project every case runs in, by name. `cases.txt` lists the cases for the probe. */
export function projectFiles(cases = CASES) {
  const files = { ...FILES };
  const lines = [];
  for (const c of cases) {
    files[fileOf(c.id)] = scriptOf(c);
    Object.assign(files, c.files ?? {});
    lines.push(`${c.id}|res://${fileOf(c.id)}|${c.frames ?? 0}`);
  }
  files['cases.txt'] = `${lines.join('\n')}\n`;
  return files;
}

/** The kinds a case must decode to on the engine with this minor version ("4.7"). */
export function expectedKinds(c, minor) {
  return [...new Set(c.differs?.[minor] ?? c.kinds)].sort();
}

// What differs between runs is not what the engine says: instance numbers, and the name of the file.
const normalizeLine = (s) => s
  .replace(/@[A-Za-z0-9]+@\d+/g, '@X@N')
  .replace(/#\d+/g, '#N')
  .replace(/case_[a-z0-9_]+\.gd/g, 'case.gd');

const MESSAGE = /^(SCRIPT ERROR|ERROR|WARNING|SCRIPT WARNING): (.*)$/;

/**
 * What the probe printed, case by case: the messages (`ERROR: ...`), normalized. Lines after the
 * probe's last word, "done", are what the engine printed on its way out.
 * @returns {Map<string, string[]>}
 */
export function parseSaid(output) {
  const said = new Map();
  let current = null;
  for (const raw of String(output).replace(/\r\n?/g, '\n').split('\n')) {
    const marker = /^--- (\S+)$/.exec(raw);
    if (marker) {
      current = [];
      said.set(marker[1], current);
      continue;
    }
    if (raw === 'done') {
      current = [];
      said.set(EXIT_CASE.id, current);
      continue;
    }
    const m = MESSAGE.exec(raw);
    if (m && current) current.push(normalizeLine(`${m[1]}: ${m[2]}`));
  }
  return said;
}
