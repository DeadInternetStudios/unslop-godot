// What a model that thinks in Unity writes, and what Godot calls it.
//
// Every replacement here names something in the Godot API; tests/unity-data.test.mjs
// checks each one against the facts, so a table entry cannot point at a name that
// does not exist. Entries are plain data: `to` replaces the matched name (the
// arguments stay where they are), `note` is what the reader needs to know.

import { dict } from '../util/dict.mjs';

/** `Mathf.X(args)` -> `x(args)`, same arguments in the same order. */
export const MATHF_FUNCTIONS = dict({
  Abs: 'abs', Acos: 'acos', Asin: 'asin', Atan: 'atan', Atan2: 'atan2', Ceil: 'ceilf',
  CeilToInt: 'ceili', Cos: 'cos', Exp: 'exp', Floor: 'floorf', FloorToInt: 'floori',
  InverseLerp: 'inverse_lerp', Lerp: 'lerpf', Log: 'log',
  Max: 'max', Min: 'min', MoveTowards: 'move_toward', PingPong: 'pingpong', Pow: 'pow',
  Round: 'roundf', RoundToInt: 'roundi', Sign: 'signf', Sin: 'sin', Sqrt: 'sqrt', Tan: 'tan',
  Approximately: 'is_equal_approx', Repeat: 'fposmod', NextPowerOfTwo: 'nearest_po2',
});

/** The typed twins of `abs`, `max`, `min` and `clamp`: they return a float or an int, where the plain ones return a Variant. */
export const FLOAT_FORMS = dict({ abs: 'absf', max: 'maxf', min: 'minf', clamp: 'clampf' });
export const INT_FORMS = dict({ abs: 'absi', max: 'maxi', min: 'mini', clamp: 'clampi' });

/** Where the Godot function is not the same function, even though the name matches. */
export const MATHF_NOTES = dict({
  Lerp: 'Unity clamps the weight to the range 0 to 1; `lerpf()` does not. Add `clampf(t, 0.0, 1.0)` if the weight can leave that range.',
  InverseLerp: 'Unity clamps the result to 0..1; `inverse_lerp()` does not.',
  Round: 'Unity rounds halves to the nearest even number (2.5 gives 2); Godot rounds halves away from zero (2.5 gives 3).',
  RoundToInt: 'Unity rounds halves to the nearest even number (2.5 gives 2); Godot rounds halves away from zero (2.5 gives 3).',
  Sign: 'Unity returns 1 for zero; Godot returns 0.',
  Log: 'With one argument this is the natural logarithm in both. Unity\'s `Mathf.Log(x, base)` is `log(x) / log(base)` in GDScript.',
});

/** Unity functions that take degrees or work differently enough that no rename is right. */
export const MATHF_MANUAL = dict({
  LerpAngle: 'Unity works in degrees and Godot\'s `lerp_angle()` in radians: `rad_to_deg(lerp_angle(deg_to_rad(a), deg_to_rad(b), t))`.',
  DeltaAngle: 'Unity works in degrees: `rad_to_deg(angle_difference(deg_to_rad(a), deg_to_rad(b)))`.',
  SmoothDamp: 'Godot has no `SmoothDamp`. A frame-rate independent smoothing is `lerp(current, target, 1.0 - exp(-k * delta))`.',
  SmoothStep: '`smoothstep(from, to, x)` takes the value itself and not a 0..1 weight; check the arguments.',
  Clamp01: '`clampf(x, 0.0, 1.0)` is the same.',
});

/** `Mathf.X` used as a value. */
export const MATHF_CONSTANTS = dict({
  PI: 'PI', Infinity: 'INF', NegativeInfinity: '-INF', Deg2Rad: '(PI / 180.0)', Rad2Deg: '(180.0 / PI)',
});

/** `Debug.Log(x)` and the Godot C# `GD.Print(x)`: the same call under a GDScript name. */
export const LOG_FUNCTIONS = dict({
  'Debug.Log': 'print', 'Debug.LogWarning': 'push_warning', 'Debug.LogError': 'push_error', 'Debug.LogException': 'push_error',
  'Debug.Assert': 'assert',
  'GD.Print': 'print', 'GD.PrintErr': 'printerr', 'GD.PrintRich': 'print_rich', 'GD.PushError': 'push_error',
  'GD.PushWarning': 'push_warning', 'GD.Randf': 'randf', 'GD.Randi': 'randi', 'GD.Load': 'load',
  'GD.Randomize': 'randomize', 'GD.Seed': 'seed',
  'Console.WriteLine': 'print', 'Console.Write': 'printraw',
});

/** Static members of value types: Unity writes them in lower case, Godot in capitals. */
export const VECTOR_CONSTANTS = dict({
  Vector2: ['zero', 'one', 'up', 'down', 'left', 'right'],
  Vector3: ['zero', 'one', 'up', 'down', 'left', 'right', 'forward', 'back'],
  Quaternion: ['identity'],
});

/** What the direction constants mean in each engine: the names match, the numbers do not. */
export const DIRECTION_NOTES = dict({
  'Vector2.up': 'Godot 2D has y pointing down: `Vector2.UP` is (0, -1), the top of the screen. Unity\'s `Vector2.up` is (0, 1).',
  'Vector2.down': 'Godot 2D has y pointing down: `Vector2.DOWN` is (0, 1), the bottom of the screen. Unity\'s `Vector2.down` is (0, -1).',
  'Vector3.forward': 'In Godot the forward direction of a node is -Z: `Vector3.FORWARD` is (0, 0, -1). Unity\'s `Vector3.forward` is (0, 0, 1), which Godot calls `Vector3.BACK`.',
  'Vector3.back': 'In Godot the forward direction of a node is -Z: `Vector3.BACK` is (0, 0, 1). Unity\'s `Vector3.back` is (0, 0, -1), which Godot calls `Vector3.FORWARD`.',
});

/** Unity `KeyCode.X` -> Godot `KEY_X`. */
export const KEYCODES = dict({
  Space: 'KEY_SPACE', Return: 'KEY_ENTER', KeypadEnter: 'KEY_KP_ENTER', Escape: 'KEY_ESCAPE', Tab: 'KEY_TAB',
  Backspace: 'KEY_BACKSPACE', Delete: 'KEY_DELETE', LeftArrow: 'KEY_LEFT', RightArrow: 'KEY_RIGHT', UpArrow: 'KEY_UP',
  DownArrow: 'KEY_DOWN', LeftShift: 'KEY_SHIFT', RightShift: 'KEY_SHIFT', LeftControl: 'KEY_CTRL', RightControl: 'KEY_CTRL',
  LeftAlt: 'KEY_ALT', RightAlt: 'KEY_ALT', Home: 'KEY_HOME', End: 'KEY_END', PageUp: 'KEY_PAGEUP', PageDown: 'KEY_PAGEDOWN',
  ...Object.fromEntries('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => [c, `KEY_${c}`])),
  ...Object.fromEntries([...Array(10).keys()].map((n) => [`Alpha${n}`, `KEY_${n}`])),
  ...Object.fromEntries([...Array(12).keys()].map((n) => [`F${n + 1}`, `KEY_F${n + 1}`])),
});

/** Unity lifecycle methods, and what Godot calls the closest thing. */
export const LIFECYCLE = dict({
  Update: { to: '_process', params: 'delta', note: '`_process(delta)` runs every rendered frame, like Unity\'s `Update`.' },
  FixedUpdate: { to: '_physics_process', params: 'delta', note: '`_physics_process(delta)` runs at a fixed rate, like Unity\'s `FixedUpdate`.' },
  LateUpdate: { to: '_process', params: 'delta', note: 'Godot has no `LateUpdate`. `_process(delta)` is the closest; to run after the other nodes, give this node a higher `process_priority`.' },
  Start: { to: '_ready', params: '', note: '`_ready()` runs once, when the node and its children are in the scene tree, like Unity\'s `Start`.' },
  Awake: { to: '_ready', params: '', note: '`_ready()` is the closest: Unity\'s `Awake` runs before `Start`, and Godot has no step before `_ready()` where the children exist. `_init()` runs earlier, but the node is not in the tree yet.' },
  OnEnable: { to: '_enter_tree', params: '', note: '`_enter_tree()` runs when the node joins the scene tree. Godot has no enable/disable: hiding a node or changing its `process_mode` is the equivalent.' },
  OnDisable: { to: '_exit_tree', params: '', note: '`_exit_tree()` runs when the node leaves the scene tree.' },
  OnDestroy: { to: '_exit_tree', params: '', note: '`_exit_tree()` runs when the node leaves the tree, including when it is freed.' },
});

/** Unity callbacks that Godot sends as a signal: connect it, and write the handler under any name. */
export const SIGNAL_CALLBACKS = dict({
  OnTriggerEnter: { signal: 'body_entered', node: 'Area3D' },
  OnTriggerEnter2D: { signal: 'body_entered', node: 'Area2D' },
  OnTriggerExit: { signal: 'body_exited', node: 'Area3D' },
  OnTriggerExit2D: { signal: 'body_exited', node: 'Area2D' },
  OnTriggerStay: { signal: 'body_entered', node: 'Area3D', stay: true },
  OnTriggerStay2D: { signal: 'body_entered', node: 'Area2D', stay: true },
  OnCollisionEnter: { signal: 'body_entered', node: 'RigidBody3D', contact: true },
  OnCollisionEnter2D: { signal: 'body_entered', node: 'RigidBody2D', contact: true },
  OnCollisionExit: { signal: 'body_exited', node: 'RigidBody3D', contact: true },
  OnCollisionExit2D: { signal: 'body_exited', node: 'RigidBody2D', contact: true },
  OnCollisionStay: { signal: 'body_entered', node: 'RigidBody3D', contact: true, stay: true },
  OnCollisionStay2D: { signal: 'body_entered', node: 'RigidBody2D', contact: true, stay: true },
  OnMouseDown: { signal: 'input_event', node: 'Area2D', click: true },
  OnMouseUp: { signal: 'input_event', node: 'Area2D', click: true },
  OnMouseEnter: { signal: 'mouse_entered', node: 'Area2D' },
  OnMouseExit: { signal: 'mouse_exited', node: 'Area2D' },
});

/** `transform.X` members of a Unity Transform and their Godot counterparts. */
export const TRANSFORM_MEMBERS = dict({
  position: { to: 'global_position', note: 'Unity\'s `transform.position` is the world position, which is `global_position`. `position` is the position relative to the parent (Unity\'s `localPosition`).' },
  localPosition: { to: 'position', note: '`position` is the position relative to the parent.' },
  rotation: { to: 'global_rotation', note: 'In 2D, `rotation` is an angle in radians, not a Quaternion. In 3D, `global_rotation` is a Vector3 of Euler angles in radians; `global_transform.basis.get_rotation_quaternion()` is the Quaternion.' },
  localRotation: { to: 'rotation', note: '`rotation` is in radians: an angle in 2D, a Vector3 of Euler angles in 3D.' },
  eulerAngles: { to: 'global_rotation_degrees', note: 'Godot has `global_rotation_degrees` (and `rotation_degrees` relative to the parent). In 2D it is one angle in degrees.' },
  localEulerAngles: { to: 'rotation_degrees', note: '`rotation_degrees` is relative to the parent.' },
  localScale: { to: 'scale', note: '`scale` is relative to the parent, like Unity\'s `localScale`.' },
  parent: { to: 'get_parent()', note: '`get_parent()` returns the parent node.' },
  childCount: { to: 'get_child_count()', note: '`get_child_count()` counts the child nodes.' },
  gameObject: { to: 'self', note: 'There is no GameObject: the node is the object. `self` is this node.' },
});

/** `transform.forward` and friends: the node's own axes in world space. 2D has no depth, so no `forward`. */
export const TRANSFORM_AXES = dict({
  3: { forward: '-global_transform.basis.z', right: 'global_transform.basis.x', up: 'global_transform.basis.y' },
  2: { right: 'global_transform.x', up: '-global_transform.y' },
});

/** Calls on `transform.` that exist under another name. */
export const TRANSFORM_METHODS = dict({
  Translate: { to: 'translate', note: '`translate(offset)` moves the node in its own (local) space, like Unity\'s `Translate`.' },
  GetChild: { to: 'get_child', note: '`get_child(index)` returns the child node at that index.' },
  Find: { to: 'get_node', note: '`get_node("Name")` finds a child by its path.' },
  SetParent: { to: 'reparent', note: '`node.reparent(new_parent)` moves a node to another parent; `add_child()` adds a new one.' },
  LookAt: { to: 'look_at', note: '`look_at(point)` turns the node toward a global point.' },
  DetachChildren: { to: null, note: 'Loop over `get_children()` and call `remove_child(child)` on each.' },
});
