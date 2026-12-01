// A004: Unity / C# in a GDScript file.
//
// A model that thinks in Unity writes `Time.deltaTime`, `GetComponent<Rigidbody2D>()`,
// `transform.position`, `Instantiate(prefab)` and `void Update()`. None of that exists in
// Godot. The rule works on tokens, because C# often does not parse as GDScript at all.
//
// Two shapes, two answers:
//   * a file that is mostly C# gets one finding that says so: fixing it call by call would
//     make a file that is still not GDScript. Godot reads C# only from a `.cs` file in the
//     .NET build, and with its own API, which is not Unity's either.
//   * GDScript with Unity names in it gets one finding per name, with the Godot name as the fix.
//
// A name that the project itself declares (an autoload called `Debug`, a variable called
// `transform`) is the project's, not Unity's.

import { dict } from '../util/dict.mjs';
import { defineRule } from './registry.mjs';
import { calleeOf, classDocsUrl, docsUrl, PROCESS_FUNCS, tokenGroup } from './util.mjs';
import {
  DIRECTION_NOTES, FLOAT_FORMS, INT_FORMS, KEYCODES, LIFECYCLE, LOG_FUNCTIONS, MATHF_CONSTANTS, MATHF_FUNCTIONS, MATHF_MANUAL,
  MATHF_NOTES, SIGNAL_CALLBACKS, TRANSFORM_AXES, TRANSFORM_MEMBERS, TRANSFORM_METHODS, VECTOR_CONSTANTS,
} from './unity-data.mjs';

const LAYOUT = new Set(['newline', 'indent', 'dedent', 'eof']);
const VALUE_TYPES = new Set(['Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i', 'Color', 'Rect2', 'Rect2i', 'Transform2D', 'Transform3D', 'Quaternion', 'Basis', 'Plane', 'AABB', 'NodePath', 'StringName', 'Projection']);

const isOp = (t, v) => !!t && t.t === 'op' && t.v === v;
const isKw = (t, v) => !!t && t.t === 'kw' && t.v === v;

// ---------------------------------------------------------------------------
// Is this file C#?

const C_TYPES = new Set(['int', 'float', 'double', 'bool', 'string', 'void', 'long', 'short', 'byte', 'char', 'decimal', 'object']);
const C_LEADERS = new Set(['using', 'namespace', 'public', 'private', 'protected', 'internal', 'foreach']);

/** Tokens by line: the unit C# is recognised by (braces hide the line ends from the lexer). */
function linesOf(toks) {
  const lines = new Map();
  for (const t of toks) {
    if (!lines.has(t.l)) lines.set(t.l, []);
    lines.get(t.l).push(t);
  }
  return lines;
}

/** What one line shows: `strong` for signs only C# has, `weak` for the semicolon GDScript also allows. */
function csharpSign(ts) {
  const first = ts[0];
  const last = ts[ts.length - 1];
  const second = ts[1];
  if (first.t === 'ident' && C_LEADERS.has(first.v) && second && second.t !== 'op') return 'strong';
  if ((first.t === 'ident' || first.t === 'kw') && C_TYPES.has(first.v) && second?.t === 'ident') return 'strong';
  for (let i = 1; i < ts.length; i++) {
    // a block brace follows `)` or `else`; a dictionary literal never does
    if (isOp(ts[i], '{') && (isOp(ts[i - 1], ')') || (ts[i - 1].t === 'ident' && ['else', 'try', 'finally', 'do'].includes(ts[i - 1].v)))) return 'strong';
  }
  if (isOp(last, ';') && ts.length >= 3) return 'weak';
  return null;
}

/** `{ first, last, signs, code }` when most of the file is C#, else null. */
function csharpFile(toks) {
  const lines = linesOf(toks);
  let strong = 0;
  let signs = 0;
  let first = null;
  let last = null;
  for (const ts of lines.values()) {
    const sign = csharpSign(ts);
    if (!sign) continue;
    signs++;
    if (sign === 'strong') strong++;
    first ??= ts[0];
    last = ts[ts.length - 1];
  }
  if (strong === 0 || signs < 3 || signs / lines.size < 0.25) return null;
  return { first, last, signs, code: lines.size };
}

// ---------------------------------------------------------------------------
// Reading tokens

function declaredNames(ctx) {
  const names = new Set();
  for (const type of ['VarDecl', 'Param', 'FuncDecl', 'ClassDecl', 'EnumDecl', 'SignalDecl']) {
    for (const n of ctx.nodes(type)) if (n.name) names.add(n.name);
  }
  for (const n of ctx.nodes('For')) if (n.var) names.add(n.var);
  return names;
}

class Reader {
  constructor(ctx) {
    this.ctx = ctx;
    this.src = ctx.ast.src;
    this.toks = ctx.ast.tokens.filter((t) => !LAYOUT.has(t.t));
    this.names = declaredNames(ctx);
    this.fns = ctx.nodes('FuncDecl');
    this.native = ctx.resolver.chain(ctx.model).native ?? null;
    this.lifecycleTaken = new Set();
  }

  t(i) { return this.toks[i]; }
  ident(i, v) { const t = this.toks[i]; return !!t && t.t === 'ident' && (v === undefined || t.v === v); }
  op(i, v) { return isOp(this.toks[i], v); }
  text(s, e) { return this.src.slice(s, e); }

  /** A name that starts an expression and that the project has not made its own. */
  head(i) {
    const t = this.toks[i];
    if (!t || t.t !== 'ident' || this.op(i - 1, '.')) return false;
    const { project } = this.ctx;
    return !this.names.has(t.v) && !project.declared.has(t.v) && !project.autoloads.has(t.v) && !project.classNames.has(t.v);
  }

  /** The innermost function that holds this offset. */
  fnAt(offset) {
    let best = null;
    for (const f of this.fns) if (f.s <= offset && offset < f.e && (!best || f.e - f.s < best.e - best.s)) best = f;
    return best;
  }

  /** The script's node is a 2D one (2), a 3D one (3), or unknown (null). */
  dimension() {
    const { native } = this;
    if (!native) return null;
    const { facts } = this.ctx;
    if (native === 'Node3D' || facts.isSubclassOf(native, 'Node3D')) return 3;
    if (native === 'CanvasItem' || facts.isSubclassOf(native, 'CanvasItem')) return 2;
    return null;
  }

  /** Does the script's own node have this member, so that writing it bare is valid? */
  onBase(to) {
    if (to === 'self') return true;
    const name = /^-?(\w+)/.exec(to)?.[1];
    return !!this.native && !!name && !!this.ctx.facts.resolve(this.native, name);
  }

  /** Does the member exist on both a Node2D and a Node3D, so a receiver of either kind accepts it? */
  onEveryNode(to) {
    const name = /^(\w+)/.exec(to)?.[1];
    const { facts } = this.ctx;
    return !!name && !!facts.resolve('Node2D', name) && !!facts.resolve('Node3D', name);
  }

  /** `( args )` after token i: { close, args: [{ s, e, text }] }, or null. */
  call(i) {
    if (!this.op(i, '(')) return null;
    const group = tokenGroup(this.toks, i);
    if (!group) return null;
    const args = [];
    let depth = 0;
    let start = null;
    let end = null;
    const flush = () => { if (start !== null) args.push({ s: start, e: end, text: this.text(start, end) }); start = null; };
    for (let k = i + 1; k < group.close; k++) {
      const t = this.toks[k];
      if (t.t === 'op' && '([{'.includes(t.v)) depth++;
      else if (t.t === 'op' && ')]}'.includes(t.v)) depth--;
      if (depth === 0 && isOp(t, ',')) { flush(); continue; }
      start ??= t.s;
      end = t.e;
    }
    flush();
    return { open: i, close: group.close, args };
  }

  /** Is this token the last of its statement: the next one is on another line, or is a `;`, or there is none? */
  endsStatement(i) {
    const t = this.toks[i];
    const n = this.toks[i + 1];
    return !n || n.l !== t.l || isOp(n, ';');
  }

  /** The leading white space of the line this offset is on. */
  indentAt(offset) {
    const start = this.src.lastIndexOf('\n', offset - 1) + 1;
    return /^[ \t]*/.exec(this.src.slice(start))[0];
  }
}

// ---------------------------------------------------------------------------
// Findings. Each matcher takes the reader and a token index and returns a finding, or null.
// `next` is where the scan goes on: past the name for a finding that has no edit over the
// arguments, past the whole call for one that rewrites it (two edits must not overlap).

const MATCHERS = [];

function finding(r, { s, e, message, note, tier = 'review', edits, facts, docs, next }) {
  return { s, e, message, fix: { tier: edits?.length ? tier : 'manual', note, edits }, facts, docs, next };
}

const span = (r, a, b) => ({ s: r.t(a).s, e: r.t(b).e });

/** `Area2D` -> `area_2d`, the name the editor gives a handler. */
const snake = (name) => name.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/([A-Za-z])(\d)/g, '$1_$2').toLowerCase();

/** `func Update():` and `void Update()` */
function lifecycle(r, i) {
  const { ctx } = r;
  const t = r.t(i);
  const csharp = isKw(t, 'void');
  const gd = isKw(t, 'func');
  if (!gd && !csharp) return null;
  const nameTok = r.t(i + 1);
  if (!nameTok || nameTok.t !== 'ident' || !r.op(i + 2, '(')) return null;
  const entry = LIFECYCLE[nameTok.v];
  const signal = SIGNAL_CALLBACKS[nameTok.v];
  if (!entry && !signal) return null;
  // a function the script calls itself is its own function, whatever it is named
  if (ctx.nodes('Call').some((c) => calleeOf(c).name === nameTok.v)) return null;
  const group = r.call(i + 2);
  if (!group) return null;
  const at = { s: nameTok.s, e: nameTok.e };
  if (signal) {
    const node = signal.node;
    const handler = `_on_${snake(node)}_${signal.signal}`;
    const params = { body_entered: 'body', body_exited: 'body', input_event: 'viewport, event, shape_idx', mouse_entered: '', mouse_exited: '' }[signal.signal];
    const wire = `connect the \`${signal.signal}\` signal of the ${node}${signal.click ? ' (and turn on its `input_pickable`)' : ''}, in the editor (Node dock, Signals) or with \`${signal.signal}.connect(${handler})\`, and write the handler as \`func ${handler}(${params}):\``;
    return finding(r, {
      ...at,
      message: `\`${nameTok.v}\` is a Unity callback: Godot never calls a function by this name, so it never runs.`,
      note: `Godot sends this as a signal: ${wire}.${signal.contact ? ' A RigidBody sends it only with `contact_monitor = true` and `max_contacts_reported` above 0.' : ''}${signal.stay ? ' There is no "stay" signal: the body is inside from `body_entered` until `body_exited`.' : ''}`,
      facts: { name: nameTok.v, signal: signal.signal },
      docs: [classDocsUrl(ctx.target, node)],
    });
  }
  const wants = entry.to;
  const clash = ctx.model.funcs.has(wants) || r.lifecycleTaken.has(wants);
  r.lifecycleTaken.add(wants);
  let edits;
  if (gd && !clash) {
    edits = [{ ...at, text: wants }];
    if (entry.params && group.close === i + 3) edits.push({ s: r.t(i + 2).e, e: r.t(i + 2).e, text: entry.params });
  }
  return finding(r, {
    ...at,
    message: `\`${nameTok.v}\` is a Unity method: Godot never calls a function by this name, so it never runs.`,
    note: `Name it \`${wants}(${entry.params})\`. ${entry.note}${clash ? ' This script already has a function with that name: merge the two.' : ''}`,
    edits, facts: { name: nameTok.v, godot: wants },
    docs: [docsUrl(ctx.target, 'tutorials/scripting/overridable_functions.html')],
  });
}
MATCHERS.push(lifecycle);

/** `Head.Member` where Head is a Unity class. */
function dotted(r, i) {
  const { ctx } = r;
  if (!r.head(i) || !r.op(i + 1, '.') || !r.ident(i + 2)) return null;
  const head = r.t(i).v;
  const member = r.t(i + 2).v;
  const key = `${head}.${member}`;
  // a Godot class is Unity's only when it lacks the member (Time.deltaTime)
  if (ctx.facts.hasClass(head) && (ctx.facts.resolve(head, member) || ctx.facts.hasEnum(head, member))) return null;
  const whole = span(r, i, i + 2);
  const call = r.call(i + 3);
  const done = call ? call.close + 1 : i + 3;
  const callSpan = call && { s: whole.s, e: r.t(call.close).e };
  const simple = (message, to, extra = {}) => finding(r, { ...whole, message, note: `\`${to}\`.`, edits: [{ ...whole, text: to }], next: i + 3, ...extra });

  if (key in LOG_FUNCTIONS && call) {
    const to = LOG_FUNCTIONS[key];
    return finding(r, {
      ...whole, message: `\`${key}\` is ${head === 'GD' ? 'Godot\'s C# API' : 'Unity'}, not GDScript.`,
      note: `Call \`${to}()\`.`, tier: 'auto', edits: [{ ...whole, text: to }], facts: { from: key, to }, next: i + 3,
    });
  }
  if (head === 'Mathf') return mathf(r, i, member, whole, call, done);

  switch (key) {
    case 'Time.deltaTime':
    case 'Time.unscaledDeltaTime':
    case 'Time.smoothDeltaTime': {
      const fn = r.fnAt(whole.s);
      let to = null;
      if (fn && PROCESS_FUNCS.has(fn.name)) to = fn.params[0]?.name ?? 'delta';
      else if (fn) to = 'get_process_delta_time()';
      return finding(r, {
        ...whole, message: '`Time.deltaTime` is Unity. Godot passes the time step to `_process(delta)` and `_physics_process(delta)`.',
        note: to ? `Use \`${to}\`.${to === 'delta' && fn.params.length === 0 ? ' The function has no `delta` parameter yet: add it (T012).' : ''}` : 'Use the `delta` parameter of `_process(delta)`, or `get_process_delta_time()` anywhere else.',
        edits: to ? [{ ...whole, text: to }] : undefined, facts: { from: key, to }, next: i + 3,
      });
    }
    case 'Time.fixedDeltaTime':
      return simple('`Time.fixedDeltaTime` is Unity.', 'get_physics_process_delta_time()', { note: 'Use `get_physics_process_delta_time()`, or the `delta` parameter inside `_physics_process(delta)`.', facts: { from: key } });
    case 'Time.time':
    case 'Time.realtimeSinceStartup':
      return simple(`\`${key}\` is Unity.`, 'Time.get_ticks_msec() / 1000.0', { note: '`Time.get_ticks_msec() / 1000.0` is the seconds since the game started.', facts: { from: key } });
    case 'Time.timeScale':
      return simple('`Time.timeScale` is Unity.', 'Engine.time_scale', { note: '`Engine.time_scale` is the same. To pause the game, set `get_tree().paused = true` instead.', facts: { from: key } });
    case 'Time.frameCount':
      return simple('`Time.frameCount` is Unity.', 'Engine.get_frames_drawn()', { note: '`Engine.get_frames_drawn()` counts the rendered frames.', facts: { from: key } });
    case 'Application.Quit':
      if (!call || call.args.length) return null;
      return finding(r, { ...callSpan, message: '`Application.Quit()` is Unity.', note: '`get_tree().quit()` ends the game.', tier: 'auto', edits: [{ ...callSpan, text: 'get_tree().quit()' }], facts: { from: key }, next: done });
    case 'Application.targetFrameRate':
      return simple('`Application.targetFrameRate` is Unity.', 'Engine.max_fps', { note: '`Engine.max_fps` caps the frame rate (0 means no cap).', facts: { from: key } });
    case 'Input.GetKey': case 'Input.GetKeyDown': case 'Input.GetKeyUp':
      return inputKey(r, member, whole, call, done);
    case 'Input.GetButton': case 'Input.GetButtonDown': case 'Input.GetButtonUp':
      return inputButton(r, member, whole, call, done);
    case 'Input.GetAxis': case 'Input.GetAxisRaw':
      return inputAxis(r, member, whole, call, done);
    case 'Input.mousePosition':
      return simple('`Input.mousePosition` is Unity.', 'get_viewport().get_mouse_position()', { note: '`get_viewport().get_mouse_position()` is the position in the window; in 2D, `get_global_mouse_position()` is the position in the world, the camera taken into account.', facts: { from: key } });
    case 'Random.Range':
      return randomRange(r, whole, call, done);
    case 'Random.value':
      return simple('`Random.value` is Unity.', 'randf()', { note: '`randf()` is a random number from 0 to 1.', tier: 'auto', facts: { from: key } });
    case 'Screen.width':
    case 'Screen.height': {
      const axis = member === 'width' ? 'x' : 'y';
      return simple(`\`${key}\` is Unity.`, `get_viewport().get_visible_rect().size.${axis}`, { note: `\`get_viewport().get_visible_rect().size.${axis}\` is the size of the game window.`, facts: { from: key } });
    }
    case 'Camera.main':
      return finding(r, { ...whole, message: '`Camera.main` is Unity.', note: 'Godot has no "main camera" tag: `get_viewport().get_camera_2d()` or `get_viewport().get_camera_3d()` returns the active one, or keep a reference with `@export var camera: Camera3D`.', facts: { from: key }, next: i + 3 });
    case 'GameObject.Find': case 'GameObject.FindWithTag': case 'GameObject.FindGameObjectWithTag': case 'GameObject.FindGameObjectsWithTag':
      return gameObjectFind(r, i, member, whole, call);
    case 'SceneManager.LoadScene':
      return finding(r, { ...whole, message: '`SceneManager.LoadScene()` is Unity.', note: '`get_tree().change_scene_to_file("res://scenes/level.tscn")` loads a scene by its path (not by name or index).', facts: { from: key }, next: i + 3 });
    case 'Resources.Load':
      return finding(r, { ...whole, message: '`Resources.Load()` is Unity.', note: '`load("res://path/to/file.tres")` or `preload(...)` loads a file by its path, extension included.', facts: { from: key }, next: i + 3 });
    case 'PlayerPrefs.SetInt': case 'PlayerPrefs.GetInt': case 'PlayerPrefs.SetFloat': case 'PlayerPrefs.GetFloat':
    case 'PlayerPrefs.SetString': case 'PlayerPrefs.GetString': case 'PlayerPrefs.Save': case 'PlayerPrefs.HasKey':
      return finding(r, { ...whole, message: '`PlayerPrefs` is Unity.', note: 'A `ConfigFile` saves settings: `var cfg := ConfigFile.new()`, `cfg.set_value("game", "volume", 0.5)`, `cfg.save("user://settings.cfg")`; `cfg.load(...)` and `cfg.get_value(...)` read them back.', facts: { from: key }, next: i + 3 });
    case 'Physics.Raycast': case 'Physics2D.Raycast':
      return finding(r, { ...whole, message: `\`${key}\` is Unity.`, note: 'Ask the physics space: `get_world_2d().direct_space_state.intersect_ray(PhysicsRayQueryParameters2D.create(from, to))` (3D: `get_world_3d()` and `PhysicsRayQueryParameters3D`). A `RayCast2D` or `RayCast3D` node does the same without code.', facts: { from: key }, next: i + 3 });
    case 'Quaternion.Euler':
      return finding(r, { ...whole, message: '`Quaternion.Euler()` is Unity.', note: 'In Godot, `Quaternion.from_euler(Vector3(x, y, z))` takes radians (Unity takes degrees): convert with `deg_to_rad()`.', facts: { from: key }, next: i + 3 });
    default:
  }

  if (head === 'KeyCode' && KEYCODES[member]) {
    return finding(r, { ...whole, message: `\`KeyCode.${member}\` is Unity.`, note: `\`${KEYCODES[member]}\` is the Godot key constant.`, tier: 'auto', edits: [{ ...whole, text: KEYCODES[member] }], facts: { from: key, to: KEYCODES[member] }, next: i + 3 });
  }
  if (VECTOR_CONSTANTS[head]?.includes(member)) {
    const to = `${head}.${member.toUpperCase()}`;
    const dir = DIRECTION_NOTES[key];
    return finding(r, {
      ...whole, message: `\`${key}\` is Unity: Godot writes its constants in capitals.`, note: `\`${to}\`.${dir ? ` ${dir}` : ''}`,
      tier: dir ? 'review' : 'auto', edits: [{ ...whole, text: to }], facts: { from: key, to }, next: i + 3,
    });
  }
  return null;
}
MATCHERS.push(dotted);

const FLOATY = /\d\.\d|\.\d|\d\.(?!\w)|\d[fF]\b|\d[eE][-+]?\d/;
const INTY = /^-?\d+$/;

function mathf(r, i, member, whole, call, done) {
  const key = `Mathf.${member}`;
  const named = (to, extra = {}) => finding(r, { ...whole, message: `\`${key}\` is Unity: GDScript has \`${to}()\`.`, note: `Call \`${to}()\`.`, edits: [{ ...whole, text: to }], facts: { from: key, to }, next: i + 3, ...extra });
  if (!call) {
    if (!(member in MATHF_CONSTANTS)) return null;
    const to = MATHF_CONSTANTS[member];
    return finding(r, { ...whole, message: `\`${key}\` is Unity.`, note: `\`${to}\`.`, tier: 'auto', edits: [{ ...whole, text: to }], facts: { from: key, to }, next: i + 3 });
  }
  const callSpan = { s: whole.s, e: r.t(call.close).e };
  if (member === 'Clamp01' && call.args.length === 1) {
    const text = `clampf(${call.args[0].text}, 0.0, 1.0)`;
    return finding(r, { ...callSpan, message: '`Mathf.Clamp01()` is Unity.', note: `\`${text}\`.`, tier: 'auto', edits: [{ ...callSpan, text }], facts: { from: key }, next: done });
  }
  const args = call.args.map((a) => a.text);
  const typed = (base) => (args.length && args.every((a) => INTY.test(a)) ? INT_FORMS[base] : args.some((a) => FLOATY.test(a)) ? FLOAT_FORMS[base] : base);
  if (member === 'Clamp' && args.length === 3) {
    const to = typed('clamp');
    return finding(r, { ...whole, message: '`Mathf.Clamp()` is Unity.', note: `\`${to}(value, min, max)\` has the same arguments.`, tier: 'auto', edits: [{ ...whole, text: to }], facts: { from: key, to }, next: i + 3 });
  }
  if (member === 'Log' && args.length !== 1) {
    return finding(r, { ...whole, message: '`Mathf.Log(x, base)` is Unity.', note: MATHF_NOTES.Log, facts: { from: key }, next: i + 3 });
  }
  if (member in MATHF_FUNCTIONS) {
    let to = MATHF_FUNCTIONS[member];
    if (['abs', 'max', 'min'].includes(to)) to = typed(to);
    const extra = MATHF_NOTES[member];
    return named(to, { note: `Call \`${to}()\`.${extra ? ` ${extra}` : ''}`, tier: extra ? 'review' : 'auto' });
  }
  if (member in MATHF_MANUAL) return finding(r, { ...whole, message: `\`${key}\` is Unity.`, note: MATHF_MANUAL[member], facts: { from: key }, next: i + 3 });
  return null;
}

function inputKey(r, member, whole, call, done) {
  if (!call || call.args.length !== 1) return null;
  const callSpan = { s: whole.s, e: r.t(call.close).e };
  const code = /^KeyCode\.(\w+)$/.exec(call.args[0].text);
  const godot = code && KEYCODES[code[1]];
  if (member === 'GetKey' && godot) {
    const text = `Input.is_key_pressed(${godot})`;
    return finding(r, { ...callSpan, message: '`Input.GetKey()` is Unity.', note: `\`${text}\` is true while the key is held.`, tier: 'auto', edits: [{ ...callSpan, text }], facts: { from: `Input.${member}` }, next: done });
  }
  const how = member === 'GetKeyDown' ? 'just_pressed' : member === 'GetKeyUp' ? 'just_released' : 'pressed';
  return finding(r, {
    ...callSpan, message: `\`Input.${member}()\` is Unity.`,
    note: `Godot has no per-key "this frame" check. Define an action in the Input Map (Project Settings, Input Map) and call \`Input.is_action_${how}("name")\`, or handle \`InputEventKey\` in \`_unhandled_input(event)\`.`,
    facts: { from: `Input.${member}` }, next: done,
  });
}

const actionName = (s) => s.replace(/^["']|["']$/g, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toLowerCase();

function inputButton(r, member, whole, call, done) {
  if (!call || call.args.length !== 1 || !/^["']/.test(call.args[0].text)) return null;
  const how = member === 'GetButtonDown' ? 'just_pressed' : member === 'GetButtonUp' ? 'just_released' : 'pressed';
  const name = actionName(call.args[0].text);
  const callSpan = { s: whole.s, e: r.t(call.close).e };
  const text = `Input.is_action_${how}("${name}")`;
  return finding(r, {
    ...callSpan, message: `\`Input.${member}()\` is Unity.`,
    note: `\`${text}\`. The action \`${name}\` has to exist in the Input Map (Project Settings, Input Map).`,
    edits: [{ ...callSpan, text }], facts: { from: `Input.${member}`, action: name }, next: done,
  });
}

function inputAxis(r, member, whole, call, done) {
  if (!call || call.args.length !== 1) return null;
  const name = call.args[0].text.replace(/^["']|["']$/g, '');
  const callSpan = { s: whole.s, e: r.t(call.close).e };
  const pair = dict({ Horizontal: ['ui_left', 'ui_right'], Vertical: ['ui_down', 'ui_up'] })[name];
  if (pair) {
    const text = `Input.get_axis("${pair[0]}", "${pair[1]}")`;
    return finding(r, {
      ...callSpan, message: `\`Input.${member}("${name}")\` is Unity.`,
      note: `\`${text}\` reads the arrow keys and the left stick and gives -1 to 1, like Unity's axis (up and right are positive). Define your own actions in the Input Map to use other keys, such as WASD.`,
      edits: [{ ...callSpan, text }], facts: { from: `Input.${member}`, axis: name }, next: done,
    });
  }
  return finding(r, {
    ...callSpan, message: `\`Input.${member}()\` is Unity.`,
    note: 'Define two actions in the Input Map (for example `move_left` and `move_right`) and call `Input.get_axis("move_left", "move_right")`: it returns -1 to 1.',
    facts: { from: `Input.${member}` }, next: done,
  });
}

function randomRange(r, whole, call, done) {
  if (!call || call.args.length !== 2) return null;
  const [a, b] = call.args.map((x) => x.text);
  const callSpan = { s: whole.s, e: r.t(call.close).e };
  if (INTY.test(a) && INTY.test(b)) {
    const text = `randi_range(${a}, ${Number(b) - 1})`;
    return finding(r, {
      ...callSpan, message: '`Random.Range(int, int)` is Unity.',
      note: `\`${text}\`: Unity leaves out the upper limit of whole numbers and \`randi_range()\` includes it, so the limit is one lower.`,
      edits: [{ ...callSpan, text }], facts: { from: 'Random.Range' }, next: done,
    });
  }
  if (FLOATY.test(a) || FLOATY.test(b)) {
    const clean = (x) => x.replace(/(\d)[fF]\b/, '$1').replace(/^(-?\d+)$/, '$1.0');
    const text = `randf_range(${clean(a)}, ${clean(b)})`;
    return finding(r, { ...callSpan, message: '`Random.Range(float, float)` is Unity.', note: `\`${text}\` includes both limits, like Unity.`, edits: [{ ...callSpan, text }], facts: { from: 'Random.Range' }, next: done });
  }
  return finding(r, {
    ...callSpan, message: '`Random.Range()` is Unity.',
    note: 'For whole numbers use `randi_range(min, max)`, which includes `max` (Unity leaves it out: subtract one). For decimals use `randf_range(min, max)`.',
    facts: { from: 'Random.Range' }, next: done,
  });
}

function gameObjectFind(r, i, member, whole, call) {
  const note = dict({
    Find: 'Nodes are found by path from a known node: `get_node("Player")` or `$Player`, or `%Player` for a node marked "Access as Unique Name". Or keep a reference with `@export var player: Node2D`.',
    FindWithTag: 'Put the nodes in a group and use `get_tree().get_first_node_in_group("tag")`, or `get_tree().get_nodes_in_group("tag")` for all of them.',
    FindGameObjectWithTag: 'Put the nodes in a group and use `get_tree().get_first_node_in_group("tag")`.',
    FindGameObjectsWithTag: 'Put the nodes in a group and use `get_tree().get_nodes_in_group("tag")`.',
  })[member];
  const to = dict({ FindWithTag: 'get_tree().get_first_node_in_group', FindGameObjectWithTag: 'get_tree().get_first_node_in_group', FindGameObjectsWithTag: 'get_tree().get_nodes_in_group' })[member];
  return finding(r, {
    ...whole, message: `\`GameObject.${member}()\` is Unity.`, note,
    edits: to && call ? [{ ...whole, text: to }] : undefined, facts: { from: `GameObject.${member}` }, next: i + 3,
  });
}

/** `transform.position`, `other.transform.position`, `transform.Translate(...)`, `transform.forward`. */
function transform(r, i) {
  const t = r.t(i);
  if (t?.t !== 'ident' || t.v !== 'transform' || !r.op(i + 1, '.') || !r.ident(i + 2)) return null;
  const viaReceiver = r.op(i - 1, '.');
  if (!viaReceiver && !r.head(i)) return null;
  const member = r.t(i + 2).v;
  const whole = span(r, i, i + 2);
  // `target.transform.position` -> `target.global_position`; a bare `transform.position` needs the member on the script's own node
  const usable = (to) => !!to && !/^(-|self$)/.test(to) && (viaReceiver ? r.onEveryNode(to) : r.onBase(to)) || (!viaReceiver && to === 'self');
  if (member in TRANSFORM_MEMBERS) {
    const m = TRANSFORM_MEMBERS[member];
    const ok = usable(m.to);
    return finding(r, {
      ...whole, message: `\`transform.${member}\` is Unity: a Godot node has no Transform component, so there is no \`transform.${member}\`. What it holds is on the node itself.`,
      note: `Use \`${m.to}\`. ${m.note}`, edits: ok ? [{ ...whole, text: m.to }] : undefined, facts: { from: `transform.${member}`, to: m.to }, next: i + 3,
    });
  }
  if (member in TRANSFORM_METHODS && r.op(i + 3, '(')) {
    const m = TRANSFORM_METHODS[member];
    const ok = m.to && usable(m.to);
    return finding(r, {
      ...whole, message: `\`transform.${member}()\` is Unity.`, note: m.note,
      edits: ok ? [{ ...whole, text: m.to }] : undefined, facts: { from: `transform.${member}`, to: m.to }, next: i + 3,
    });
  }
  if (['forward', 'right', 'up'].includes(member)) {
    const dim = r.dimension();
    const to = !viaReceiver && dim ? TRANSFORM_AXES[dim][member] : null;
    return finding(r, {
      ...whole, message: `\`transform.${member}\` is Unity.`,
      note: to ? `Use \`${to}\`: the node's own ${member} direction in world space.${dim === 2 ? ' In 2D y points down, so up is the negative y axis.' : ' In Godot a node faces -Z.'}`
        : 'Use the axes of `global_transform`: in 3D `global_transform.basis.x`, `global_transform.basis.y` and `-global_transform.basis.z` for forward; in 2D `global_transform.x` and `-global_transform.y`.',
      edits: to ? [{ ...whole, text: to }] : undefined, facts: { from: `transform.${member}`, to }, next: i + 3,
    });
  }
  return null;
}
MATCHERS.push(transform);

/** `other.gameObject`, `.CompareTag("x")`, `gameObject.SetActive(x)`: the GameObject that does not exist. */
function gameObjectMembers(r, i) {
  const { ctx } = r;
  const t = r.t(i);
  if (t?.t !== 'ident') return null;
  if (t.v === 'gameObject' && r.op(i - 1, '.') && !r.op(i + 1, '(') && !ctx.project.declared.has('gameObject')) {
    const dot = r.t(i - 1);
    return finding(r, {
      s: dot.s, e: t.e, message: '`.gameObject` is Unity: a Godot node is its own object.',
      note: 'Delete `.gameObject`: the node you have is the object.', edits: [{ s: dot.s, e: t.e, text: '' }], facts: { from: 'gameObject' }, next: i + 1,
    });
  }
  if (t.v === 'CompareTag' && r.op(i - 1, '.') && r.op(i + 1, '(') && !ctx.project.declared.has('CompareTag')) {
    return finding(r, {
      s: t.s, e: t.e, message: '`CompareTag()` is Unity.',
      note: '`is_in_group("name")` asks whether the node is in the group; add the node to the group in the editor (Node dock, Groups) or with `add_to_group("name")`.',
      edits: [{ s: t.s, e: t.e, text: 'is_in_group' }], facts: { from: 'CompareTag' }, next: i + 1,
    });
  }
  if (t.v === 'SetActive' && r.op(i - 1, '.') && r.op(i + 1, '(') && !ctx.project.declared.has('SetActive')) {
    return finding(r, {
      s: t.s, e: t.e, message: '`SetActive()` is Unity.',
      note: 'Godot has no active flag. `visible = false` hides a 2D or 3D node. To stop it running too, set `process_mode = Node.PROCESS_MODE_DISABLED`; its physics, if it has any, needs `set_deferred("disabled", true)` on the collision shape.',
      facts: { from: 'SetActive' }, next: i + 1,
    });
  }
  return null;
}
MATCHERS.push(gameObjectMembers);

/** `GetComponent<T>()` and `FindObjectOfType<T>()`: no components in Godot. */
function generics(r, i) {
  if (!r.head(i)) return null;
  const name = r.t(i).v;
  const advice = dict({
    GetComponent: 'Godot has no components: the parts of a game object are child nodes. Keep a reference to the child (`@onready var body: RigidBody2D = $RigidBody2D`), or use `self` when the script is on that node.',
    GetComponentInChildren: 'Godot has no components: the parts are child nodes. `find_child("Name")` finds one by name, or keep a reference with `@onready var part: Node = $Path/To/Part`.',
    GetComponentInParent: 'Godot has no components. `get_parent()` returns the parent node; keep it as `@onready var parent: Node = get_parent()`.',
    GetComponents: 'Godot has no components: loop over `get_children()` and test each with `is` (`if child is Area2D:`).',
    AddComponent: 'Godot has no components: create a node (`var body := RigidBody2D.new()`) and add it with `add_child(body)`.',
    FindObjectOfType: 'Put the nodes in a group and use `get_tree().get_first_node_in_group("name")`, or keep a reference with `@export var target: Node`.',
    FindObjectsOfType: 'Put the nodes in a group and use `get_tree().get_nodes_in_group("name")`.',
    FindFirstObjectByType: 'Put the nodes in a group and use `get_tree().get_first_node_in_group("name")`.',
  })[name];
  if (!advice) return null;
  let k = i + 1;
  if (r.op(k, '<')) {
    let depth = 0;
    for (; k < r.toks.length; k++) {
      if (r.op(k, '<')) depth++;
      else if (r.op(k, '>')) { depth--; if (depth === 0) { k++; break; } }
      else if (r.t(k).l !== r.t(i).l) return null;
    }
  }
  const call = r.call(k);
  if (!call) return null;
  return finding(r, { s: r.t(i).s, e: r.t(call.close).e, message: `\`${name}\` is Unity: Godot has no components.`, note: advice, facts: { from: name }, next: k });
}
MATCHERS.push(generics);

/** `Instantiate(prefab)`, `Destroy(obj)`, `StartCoroutine(Run())`, `Invoke("f", 1f)`. */
function bareCalls(r, i) {
  if (!r.head(i)) return null;
  const name = r.t(i).v;
  if (!['Instantiate', 'Destroy', 'DontDestroyOnLoad', 'StartCoroutine', 'StopCoroutine', 'StopAllCoroutines', 'Invoke', 'InvokeRepeating', 'CancelInvoke'].includes(name)) return null;
  const call = r.call(i + 1);
  if (!call) return null;
  const callSpan = span(r, i, call.close);
  const one = call.args.length === 1 ? call.args[0].text : null;
  const base = { ...callSpan, facts: { from: name } };
  switch (name) {
    case 'Instantiate': return instantiate(r, i, call, callSpan, one);
    case 'Destroy': {
      if (one && /^[\w.]+$/.test(one)) {
        const own = ['gameObject', 'this', 'self', 'this.gameObject', 'transform.gameObject'].includes(one);
        const target = own ? '' : `${one.replace(/\.gameObject$/, '')}.`;
        return finding(r, { ...base, message: '`Destroy()` is Unity: a node frees itself with `queue_free()`.', note: '`queue_free()` removes the node at the end of the frame, and its children with it.', edits: [{ ...callSpan, text: `${target}queue_free()` }], next: call.close + 1 });
      }
      return finding(r, { ...base, message: '`Destroy()` is Unity: a node frees itself with `queue_free()`.', note: 'Call `queue_free()` on the node. For a delay (`Destroy(obj, 2f)`), `await get_tree().create_timer(2.0).timeout` first.', next: i + 1 });
    }
    case 'StartCoroutine': {
      const inner = call.args.length === 1 ? /^(\w+\(.*\))$/s.exec(one) : null;
      return finding(r, { ...base, message: '`StartCoroutine()` is Unity: in Godot a function that uses `await` is already a coroutine.', note: 'Call the function directly (`run()`): it runs until the first `await` and carries on later. Replace each `yield return` inside it with `await`.', edits: inner ? [{ ...callSpan, text: inner[1] }] : undefined, next: inner ? call.close + 1 : i + 1 });
    }
    case 'Invoke':
    case 'InvokeRepeating':
      return finding(r, { ...base, message: `\`${name}()\` is Unity.`, note: name === 'Invoke' ? 'Wait, then call: `await get_tree().create_timer(seconds).timeout` followed by the call; or add a `Timer` node and connect its `timeout` signal.' : 'Add a `Timer` node, set `wait_time`, leave `one_shot` off and connect its `timeout` signal to the function.', next: i + 1 });
    case 'DontDestroyOnLoad':
      return finding(r, { ...base, message: '`DontDestroyOnLoad()` is Unity.', note: 'Godot keeps a node across scene changes when it is an autoload (Project Settings, Globals, Autoload).', next: i + 1 });
    default:
      return finding(r, { ...base, message: `\`${name}()\` is Unity: Godot has no coroutine objects to stop.`, note: 'Keep a flag the coroutine checks after each `await`, or free the Timer or Tween that drives it.', next: i + 1 });
  }
}
MATCHERS.push(bareCalls);

/** `var e = Instantiate(prefab)`: Unity puts the copy in the scene, Godot needs `add_child`. */
function instantiate(r, i, call, callSpan, one) {
  const base = { ...callSpan, facts: { from: 'Instantiate' } };
  const why = '`Instantiate()` is Unity: in Godot a scene (a `PackedScene`) makes the copy, and the copy joins the game only when it is added to a node.';
  const loads = 'Get the scene with `@export var prefab: PackedScene` (then assign it in the editor) or `preload("res://scenes/thing.tscn")`.';
  // [var] NAME [: Type] (= | :=) Instantiate(prefab)   as a whole statement
  let k = i - 1;
  if (one && /^[\w.]+$/.test(one) && (r.op(k, '=') || r.op(k, ':=')) && r.endsStatement(call.close)) {
    k--; // the name, or the type of `name: Type`
    if (r.ident(k) && r.op(k - 1, ':')) k -= 2;
    const nameTok = r.t(k);
    const firstIdx = isKw(r.t(k - 1), 'var') ? k - 1 : k;
    const before = r.t(firstIdx - 1);
    if (nameTok?.t === 'ident' && (!before || before.l !== r.t(firstIdx).l)) {
      const indent = r.indentAt(r.t(firstIdx).s);
      const text = `${one}.instantiate()\n${indent}get_tree().current_scene.add_child(${nameTok.v})`;
      return finding(r, { ...base, message: why, note: `The copy is made with \`${one}.instantiate()\` and added to the scene root, where Unity puts it (added to \`self\` instead, it would move with this node). ${loads}`, edits: [{ ...callSpan, text }], next: call.close + 1 });
    }
  }
  return finding(r, {
    ...base, message: why,
    note: `Call \`instantiate()\` on the scene${one ? ` (\`${one}.instantiate()\`)` : ''}, set its \`position\`, and add it with \`get_tree().current_scene.add_child(node)\`. ${loads}`,
    next: i + 1,
  });
}

/** `yield return new WaitForSeconds(1f)` and friends. */
function yieldReturn(r, i) {
  if (!r.ident(i, 'yield') || !isKw(r.t(i + 1), 'return') || r.op(i - 1, '.')) return null;
  const start = r.t(i).s;
  let k = i + 2;
  if (isKw(r.t(k), 'null')) {
    const callSpan = { s: start, e: r.t(k).e };
    return finding(r, { ...callSpan, message: '`yield return null` is Unity.', note: '`await get_tree().process_frame` waits one frame.', edits: [{ ...callSpan, text: 'await get_tree().process_frame' }], facts: { from: 'yield return null' }, next: k + 1 });
  }
  if (r.ident(k, 'new')) k++;
  if (!r.ident(k)) return null;
  const type = r.t(k).v;
  const call = r.call(k + 1);
  if (!call) return null;
  const arg = call.args[0]?.text?.replace(/(\d)[fF]\b/, '$1');
  const wait = dict({
    WaitForSeconds: arg && `await get_tree().create_timer(${arg}).timeout`,
    WaitForSecondsRealtime: arg && `await get_tree().create_timer(${arg}, true, false, true).timeout`,
    WaitForEndOfFrame: 'await get_tree().process_frame',
    WaitForFixedUpdate: 'await get_tree().physics_frame',
  })[type];
  if (!wait) return null;
  const callSpan = { s: start, e: r.t(call.close).e };
  return finding(r, { ...callSpan, message: `\`yield return new ${type}(...)\` is Unity: GDScript waits with \`await\`.`, note: `Write \`${wait}\`. The function it is in becomes a coroutine by itself; there is no IEnumerator.`, edits: [{ ...callSpan, text: wait }], facts: { from: `yield return ${type}` }, next: call.close + 1 });
}
MATCHERS.push(yieldReturn);

/** `new Vector2(1, 2)` and `new Timer()` */
function newExpr(r, i) {
  if (!r.ident(i, 'new') || !r.ident(i + 1) || r.op(i - 1, '.') || r.names.has('new')) return null;
  const type = r.t(i + 1).v;
  if (r.op(i + 2, '<')) return null;
  const call = r.call(i + 2);
  if (!call) return null;
  const { ctx } = r;
  const head = span(r, i, i + 1);
  if (VALUE_TYPES.has(type)) {
    return finding(r, { ...head, message: `\`new ${type}(...)\` is C#: GDScript builds a value without \`new\`.`, note: `Write \`${type}(...)\`.`, tier: 'auto', edits: [{ ...head, text: type }], facts: { from: 'new' }, next: i + 2 });
  }
  if (ctx.facts.hasClass(type) || ctx.project.classNames.has(type)) {
    return finding(r, { ...head, message: `\`new ${type}(...)\` is C#: in GDScript \`new()\` is a method of the class.`, note: `Write \`${type}.new(...)\`.`, tier: 'auto', edits: [{ ...head, text: `${type}.new` }], facts: { from: 'new' }, next: i + 2 });
  }
  return null;
}
MATCHERS.push(newExpr);

/** `this` */
function thisKeyword(r, i) {
  if (!r.ident(i, 'this') || r.names.has('this') || r.op(i - 1, '.')) return null;
  const t = r.t(i);
  return finding(r, { s: t.s, e: t.e, message: '`this` is C#: GDScript calls the current object `self`.', note: 'Write `self`. It is usually not needed at all: `self.position` is `position`.', tier: 'auto', edits: [{ s: t.s, e: t.e, text: 'self' }], facts: { from: 'this' }, next: i + 1 });
}
MATCHERS.push(thisKeyword);

/** `5f`, `0.5f`: the lexer sees a number followed by a name. */
function floatSuffix(r, i) {
  const t = r.t(i);
  const n = r.t(i + 1);
  if (t?.t !== 'num' || n?.t !== 'ident' || n.s !== t.e || !/^[fFdDmM]$/.test(n.v)) return null;
  const text = /[.eE]/.test(t.v) ? t.v : `${t.v}.0`;
  return finding(r, { s: t.s, e: n.e, message: `\`${t.v}${n.v}\` is C#: a number does not take a type letter in GDScript.`, note: `Write \`${text}\`: a decimal point makes it a float.`, tier: 'auto', edits: [{ s: t.s, e: n.e, text }], facts: { from: `${t.v}${n.v}` }, next: i + 2 });
}
MATCHERS.push(floatSuffix);

/** `i++` and `i--` as statements */
function incDec(r, i) {
  const t = r.t(i);
  if (t?.t !== 'ident' || r.op(i - 1, '.')) return null;
  const a = r.t(i + 1);
  const b = r.t(i + 2);
  if (!(isOp(a, '+') && isOp(b, '+')) && !(isOp(a, '-') && isOp(b, '-'))) return null;
  if (a.s !== t.e || b.s !== a.e) return null;
  const after = r.t(i + 3);
  if (after && after.l === b.l && !isOp(after, ';')) return null; // `a++ + b` is not a statement
  const text = `${t.v} ${a.v}= 1`;
  return finding(r, { s: t.s, e: b.e, message: `\`${t.v}${a.v}${a.v}\` is C#: GDScript has no increment operator.`, note: `Write \`${text}\`.`, tier: 'auto', edits: [{ s: t.s, e: b.e, text }], facts: { from: `${a.v}${a.v}` }, next: i + 3 });
}
MATCHERS.push(incDec);

/** `using UnityEngine;` */
function usingLine(r, i) {
  const t = r.t(i);
  if (!r.ident(i, 'using') || !r.ident(i + 1) || (r.t(i - 1) && r.t(i - 1).l === t.l)) return null;
  let k = i + 1;
  while (r.t(k) && r.t(k).l === t.l && !r.op(k, ';')) k++;
  if (!r.op(k, ';')) return null;
  const lineEnd = r.src.indexOf('\n', r.t(k).e);
  const start = r.src.lastIndexOf('\n', t.s - 1) + 1;
  const text = r.text(t.s, r.t(k).e);
  return finding(r, { s: t.s, e: r.t(k).e, message: `\`${text}\` is C#: GDScript has no imports.`, note: 'Delete the line. Every Godot class is available by its name.', tier: 'auto', edits: [{ s: start, e: lineEnd === -1 ? r.src.length : lineEnd + 1, text: '' }], facts: { from: 'using' }, next: k + 1 });
}
MATCHERS.push(usingLine);

// ---------------------------------------------------------------------------

defineRule({
  id: 'A004',
  family: 'A',
  title: 'Unity / C# in a GDScript file',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '`Time.deltaTime`, `GetComponent<T>()`, `transform.position`, `Instantiate(prefab)`, `void Update()`, `new Vector2(1f, 2f)`, or a whole file of C#: Unity code written into a Godot script.',
  why: 'Godot has none of Unity\'s names: no components, no `Time.deltaTime`, no `Update()` that is called by itself. The engine does not recognise `Update`, so it never runs, and C# syntax is a parse error that keeps the whole script from loading. Each name has a Godot counterpart, and the notes say where the meaning differs (the up direction, degrees against radians).',
  supersedes: ['A001', 'A003', 'A005'],
  check(ctx, rule) {
    const r = new Reader(ctx);
    const whole = csharpFile(r.toks);
    if (whole) {
      ctx.report(rule, {
        s: whole.first.s, e: whole.last.e,
        message: `This script is C#, not GDScript: ${whole.signs} of ${whole.code} lines use C# syntax (a brace after \`)\`, \`public\` or \`private\`, a type name before a variable, a \`;\` at the end).`,
        fix: {
          tier: 'manual',
          note: 'A `.gd` file has to be GDScript: indentation instead of braces, `func` instead of a return type, no semicolons. Rewrite the file in GDScript. If you meant C#, Godot reads it only in the .NET build of the editor, from a `.cs` file, with Godot\'s own API (not Unity\'s: no `MonoBehaviour`, `Update()` or `Time.deltaTime`).',
        },
        facts: { csharpLines: whole.signs, codeLines: whole.code },
        docs: [docsUrl(ctx.target, 'tutorials/scripting/gdscript/gdscript_basics.html')],
      });
      return;
    }
    for (let i = 0; i < r.toks.length; i++) {
      for (const matcher of MATCHERS) {
        const found = matcher(r, i);
        if (!found) continue;
        const { next, ...data } = found;
        ctx.report(rule, data);
        i = Math.max(i, (next ?? i + 1) - 1);
        break;
      }
    }
  },
});
