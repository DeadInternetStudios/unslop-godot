// The rows of references/godot3-to-4.md that no table holds: syntax and calls that changed shape.
//
// `old` and `new` are what the page shows. `code` is a script that holds the Godot 3 form, and
// tests/godot3-sheet.test.mjs scans every one of them, so a row cannot describe a mistake the
// scanner does not report. Names inside backticks in `new` are checked against the facts by
// tools/build-godot3-sheet.mjs.

export const SYNTAX = [
  { old: 'tool', new: '`@tool`', code: 'tool\nextends Node\n' },
  { old: 'onready var label = $Label', new: '`@onready var label = $Label`', code: 'extends Node\n\nonready var label = $Label\n' },
  { old: 'export var speed = 5', new: '`@export var speed = 5`', code: 'extends Node\n\nexport var speed = 5\n' },
  { old: 'export(int, 0, 10) var level', new: '`@export_range(0, 10) var level: int`', code: 'extends Node\n\nexport(int, 0, 10) var level = 3\n' },
  { old: 'export(int, "Warrior", "Mage") var kind', new: '`@export_enum("Warrior", "Mage") var kind: int`', code: 'extends Node\n\nexport(int, "Warrior", "Mage") var kind\n' },
  { old: 'export(String, FILE) var path', new: '`@export_file var path: String`', code: 'extends Node\n\nexport(String, FILE) var path = ""\n' },
  { old: 'export(Color, RGB) var tint', new: '`@export_color_no_alpha var tint: Color`', code: 'extends Node\n\nexport(Color, RGB) var tint\n' },
  { old: 'export(Array, String) var names', new: '`@export var names: Array[String]`', code: 'extends Node\n\nexport(Array, String) var names = []\n' },
  { old: 'var hp = 5 setget set_hp, get_hp', new: '`var hp = 5:` with `set = set_hp` and `get = get_hp` on the next two lines', code: 'extends Node\n\nvar hp = 5 setget set_hp, get_hp\n\nfunc set_hp(v):\n\thp = v\n\nfunc get_hp():\n\treturn hp\n' },
  { old: 'yield(get_tree().create_timer(1.0), "timeout")', new: '`await get_tree().create_timer(1.0).timeout`', code: 'extends Node\n\nfunc _ready():\n\tyield(get_tree().create_timer(1.0), "timeout")\n' },
  { old: 'yield(get_tree(), "idle_frame")', new: '`await get_tree().process_frame`', code: 'extends Node\n\nfunc _ready():\n\tyield(get_tree(), "idle_frame")\n' },
  { old: 'yield(button, "pressed")', new: '`await button.pressed`', code: 'extends Node\n\nfunc _ready():\n\tvar button = Button.new()\n\tyield(button, "pressed")\n' },
  { old: 'remote func f()', new: '`@rpc("any_peer") func f()`', code: 'extends Node\n\nremote func f():\n\tpass\n' },
  { old: 'remotesync func f()', new: '`@rpc("any_peer", "call_local") func f()`', code: 'extends Node\n\nremotesync func f():\n\tpass\n' },
  { old: 'puppet func f()', new: '`@rpc("authority") func f()`', code: 'extends Node\n\npuppet func f():\n\tpass\n' },
  { old: 'master func f()', new: '`@rpc("any_peer") func f()`, called with `rpc_id(get_multiplayer_authority())`', code: 'extends Node\n\nmaster func f():\n\tpass\n' },
  { old: 'puppet var x', new: 'no remote variables: replicate the property with a `MultiplayerSynchronizer`', code: 'extends Node\n\npuppet var x = 1\n' },
  { old: 'class_name Foo, "icon.svg"', new: '`@icon("icon.svg")` on the line above `class_name Foo`', code: 'extends Node\nclass_name Foo, "icon.svg"\n' },
];

export const CALLS = [
  { old: 'connect("pressed", self, "_on_pressed")', new: '`pressed.connect(_on_pressed)`, or `connect("pressed", Callable(self, "_on_pressed"))`', code: 'extends Node\n\nfunc _ready():\n\tconnect("pressed", self, "_on_pressed")\n\nfunc _on_pressed():\n\tpass\n' },
  { old: 'funcref(self, "method")', new: '`Callable(self, "method")`', code: 'extends Node\n\nfunc _ready():\n\tvar cb = funcref(self, "method")\n\nfunc method():\n\tpass\n' },
  { old: 'move_and_slide(velocity, Vector2.UP)', new: 'set `velocity`, then call `move_and_slide()` with no arguments and read `velocity` afterwards; `up_direction` holds the up vector', code: 'extends KinematicBody2D\n\nvar velocity = Vector2.ZERO\n\nfunc _physics_process(delta):\n\tvelocity = move_and_slide(velocity, Vector2.UP)\n' },
  { old: 'move_and_slide_with_snap(velocity, snap, Vector2.UP)', new: 'set `floor_snap_length`, then call `move_and_slide()`', code: 'extends KinematicBody2D\n\nvar velocity = Vector2.ZERO\n\nfunc _physics_process(delta):\n\tvelocity = move_and_slide_with_snap(velocity, Vector2.DOWN * 8, Vector2.UP)\n' },
  { old: '$Tween.interpolate_property($Sprite, "position", from, to, 1.0)', new: '`create_tween().tween_property($Sprite, "position", to, 1.0)`', code: 'extends Node2D\n\nfunc _ready():\n\t$Tween.interpolate_property($Sprite, "position", Vector2.ZERO, Vector2(10, 10), 1.0)\n\t$Tween.start()\n' },
  { old: 'get_tree().set_input_as_handled()', new: '`get_viewport().set_input_as_handled()`', code: 'extends Node\n\nfunc _input(event):\n\tget_tree().set_input_as_handled()\n' },
];
