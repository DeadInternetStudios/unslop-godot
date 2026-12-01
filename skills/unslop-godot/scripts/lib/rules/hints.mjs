// What a model usually meant when it called a member that does not exist.
// Replacements are checked against the facts for the project's version when a
// hint is used; the tests fail if one names something Godot never had.

const ROWS = [
  // Array
  ['Array', 'push', ['push_back', 'append']],
  ['Array', 'add', ['append', 'push_back']],
  ['Array', 'length', ['size']],
  ['Array', 'len', ['size']],
  ['Array', 'count_items', ['size']],
  ['Array', 'pop', ['pop_back']],
  ['Array', 'remove', ['remove_at', 'erase']],
  ['Array', 'contains', ['has']],
  ['Array', 'includes', ['has']],
  ['Array', 'indexOf', ['find']],
  ['Array', 'index_of', ['find']],
  ['Array', 'first', ['front']],
  ['Array', 'last', ['back']],
  ['Array', 'extend', ['append_array']],
  ['Array', 'random', ['pick_random']],
  ['Array', 'sort_by', ['sort_custom']],
  ['Array', 'isEmpty', ['is_empty']],
  // Dictionary
  ['Dictionary', 'length', ['size']],
  ['Dictionary', 'len', ['size']],
  ['Dictionary', 'count', ['size']],
  ['Dictionary', 'has_key', ['has']],
  ['Dictionary', 'contains', ['has']],
  ['Dictionary', 'contains_key', ['has']],
  ['Dictionary', 'remove', ['erase']],
  ['Dictionary', 'delete', ['erase']],
  ['Dictionary', 'items', [], 'GDScript has no items(). Loop over the keys: `for key in dict:` and read `dict[key]`.'],
  ['Dictionary', 'add', [], 'Assign by key instead: `dict[key] = value`.'],
  ['Dictionary', 'set', [], 'Assign by key instead: `dict[key] = value`.'],
  // String
  ['String', 'len', ['length']],
  ['String', 'size', ['length']],
  ['String', 'startswith', ['begins_with']],
  ['String', 'starts_with', ['begins_with']],
  ['String', 'endswith', ['ends_with']],
  ['String', 'lower', ['to_lower']],
  ['String', 'upper', ['to_upper']],
  ['String', 'lowercase', ['to_lower']],
  ['String', 'uppercase', ['to_upper']],
  ['String', 'strip', ['strip_edges']],
  ['String', 'trim', ['strip_edges']],
  ['String', 'isdigit', ['is_valid_int']],
  ['String', 'is_numeric', ['is_valid_int', 'is_valid_float']],
  // vectors
  ['Vector2', 'normalize', ['normalized']],
  ['Vector2', 'magnitude', ['length']],
  ['Vector2', 'sqrMagnitude', ['length_squared']],
  ['Vector2', 'rotate', ['rotated']],
  ['Vector3', 'normalize', ['normalized']],
  ['Vector3', 'magnitude', ['length']],
  ['Vector3', 'sqrMagnitude', ['length_squared']],
  // Node
  ['Node', 'destroy', ['queue_free']],
  ['Node', 'delete', ['queue_free']],
  ['Node', 'remove_self', ['queue_free']],
  ['Node', 'find', ['find_child']],
  ['Node', 'get_node_by_name', ['get_node', 'find_child']],
  ['Node', 'get_child_by_name', ['get_node', 'find_child']],
  ['Node', 'get_children_count', ['get_child_count']],
  ['Node', 'add', ['add_child']],
  ['Node', 'children', ['get_children']],
  ['Node', 'set_parent', ['reparent', 'add_child']],
  // input
  ['Input', 'is_key_down', ['is_key_pressed']],
  ['Input', 'is_action_down', ['is_action_pressed']],
  ['Input', 'is_action_held', ['is_action_pressed']],
  ['Input', 'is_pressed', ['is_action_pressed']],
  ['Input', 'is_action_triggered', ['is_action_just_pressed']],
  ['Input', 'get_mouse_position', [], 'Input has no mouse position. Use `get_viewport().get_mouse_position()` or, in a Node2D, `get_global_mouse_position()`.'],
  // scene tree
  ['SceneTree', 'reload_scene', ['reload_current_scene']],
  ['SceneTree', 'quit_game', ['quit']],
  ['SceneTree', 'load_scene', ['change_scene_to_file']],
  ['SceneTree', 'get_node', [], 'SceneTree has no get_node(). Use `get_tree().root.get_node(...)`, a group, or an autoload.'],
  // bodies
  ['CharacterBody2D', 'is_player_on_floor', ['is_on_floor']],
  ['CharacterBody2D', 'is_grounded', ['is_on_floor']],
  ['CharacterBody2D', 'on_floor', ['is_on_floor']],
  ['CharacterBody3D', 'is_player_on_floor', ['is_on_floor']],
  ['CharacterBody3D', 'is_grounded', ['is_on_floor']],
  ['CharacterBody3D', 'on_floor', ['is_on_floor']],
  // audio, timers, animation
  ['AudioStreamPlayer', 'play_sound', ['play']],
  ['AudioStreamPlayer2D', 'play_sound', ['play']],
  ['AudioStreamPlayer3D', 'play_sound', ['play']],
  ['Timer', 'start_timer', ['start']],
  ['Timer', 'restart', ['start']],
  ['Timer', 'wait', [], 'A Timer has no wait(). Use `await timer.timeout`, or `await get_tree().create_timer(seconds).timeout`.'],
  ['Sprite2D', 'play', [], 'Sprite2D cannot animate. Use an AnimatedSprite2D (its `play()`), or an AnimationPlayer.'],
  ['Sprite2D', 'stop', [], 'Sprite2D cannot animate. Use an AnimatedSprite2D or an AnimationPlayer.'],
  ['Label', 'set_txt', ['set_text']],
  ['Label', 'settext', ['set_text']],
  ['Button', 'set_label', ['set_text']],
  // more vector, time, input, camera and sprite guesses
  ['Vector2', 'distance_to_point', ['distance_to']],
  ['Vector2', 'distance', ['distance_to']],
  ['Vector2', 'dot_product', ['dot']],
  ['Vector2', 'cross_product', ['cross']],
  ['Vector2', 'get_length', ['length']],
  ['Vector2', 'get_normalized', ['normalized']],
  ['Vector3', 'distance_to_point', ['distance_to']],
  ['Vector3', 'distance', ['distance_to']],
  ['Vector3', 'dot_product', ['dot']],
  ['Vector3', 'cross_product', ['cross']],
  ['Vector3', 'get_length', ['length']],
  ['Vector3', 'get_normalized', ['normalized']],
  ['Time', 'get_current_time', ['get_time_string_from_system', 'get_ticks_msec']],
  ['Time', 'get_time', ['get_ticks_msec']],
  ['Time', 'get_ticks', ['get_ticks_msec']],
  ['Time', 'get_delta', [], 'Time has no delta. Use the `delta` argument of _process() and _physics_process().'],
  ['Input', 'get_input_direction', ['get_vector']],
  ['Input', 'get_direction', ['get_vector']],
  ['Input', 'get_movement', ['get_vector']],
  ['Input', 'get_horizontal', ['get_axis']],
  ['Camera2D', 'shake', [], 'Camera2D has no shake(). Set its `offset` to a small random Vector2 each frame for a moment, or tween it.'],
  ['Camera3D', 'shake', [], 'Camera3D has no shake(). Move its `h_offset` and `v_offset` by a small random amount each frame for a moment, or tween them.'],
  ['Sprite2D', 'set_color', [], 'Sprite2D has no color. Tint it with `modulate` or `self_modulate`.'],
  ['Sprite2D', 'set_image', ['set_texture']],
  ['Sprite2D', 'set_sprite', ['set_texture']],
  ['Sprite2D', 'flip', [], 'Use `flip_h` or `flip_v`.'],
  ['Timer', 'begin', ['start']],
  ['Timer', 'set_time', ['set_wait_time']],
  ['Timer', 'is_running', [], 'A Timer has no is_running(). Use `not timer.is_stopped()`.'],
  ['Node', 'get_parent_node', ['get_parent']],
  ['Node', 'get_child_node', ['get_child']],
  ['Node', 'add_child_node', ['add_child']],
  ['Node', 'remove_child_node', ['remove_child']],
  ['Node', 'queue_destroy', ['queue_free']],
  ['Node', 'free_node', ['queue_free']],
  ['Node', 'is_valid', [], 'Use `is_instance_valid(node)`.'],
  ['AudioStreamPlayer', 'set_volume', ['set_volume_db']],
  ['AudioStreamPlayer2D', 'set_volume', ['set_volume_db']],
  ['AudioStreamPlayer3D', 'set_volume', ['set_volume_db']],
  ['SceneTree', 'change_scene', ['change_scene_to_file']],
  ['SceneTree', 'change_scene_to', ['change_scene_to_packed', 'change_scene_to_file']],
  ['SceneTree', 'restart_scene', ['reload_current_scene']],
  ['SceneTree', 'get_current_scene', [], 'Read the property: `get_tree().current_scene`.'],
  ['Array', 'append_all', ['append_array']],
  ['Array', 'add_all', ['append_array']],
  ['Array', 'remove_item', ['erase']],
  ['Array', 'insert_at', ['insert']],
  ['Array', 'get_random', ['pick_random']],
  ['Array', 'copy', ['duplicate']],
  ['Array', 'clone', ['duplicate']],
  ['Array', 'sum', [], 'GDScript arrays have no sum(). Add up the items in a loop, or use `arr.reduce(func(a, b): return a + b, 0)`.'],
  ['Dictionary', 'get_keys', ['keys']],
  ['Dictionary', 'get_values', ['values']],
  ['Dictionary', 'clone', ['duplicate']],
  ['Dictionary', 'copy', ['duplicate']],
  ['Dictionary', 'get_or_default', ['get']],
  ['String', 'split_string', ['split']],
  ['String', 'replace_all', ['replace']],
  ['String', 'toInt', ['to_int']],
  ['String', 'parse_int', ['to_int']],
  ['String', 'substring', ['substr']],
  ['String', 'indexOf', ['find']],
  ['String', 'index_of', ['find']],
];

const BY_MEMBER = new Map();
for (const [cls, from, use, note] of ROWS) {
  let list = BY_MEMBER.get(from);
  if (!list) BY_MEMBER.set(from, (list = []));
  list.push({ cls, from, use, note: note ?? null });
}

export const HINT_ROWS = ROWS;

/** Replacement names for `cls.member`, validated against the facts. */
export function hintFor(facts, cls, member) {
  const rows = BY_MEMBER.get(member);
  if (!rows) return null;
  for (const row of rows) {
    if (!facts.isSubclassOf(cls, row.cls)) continue;
    const use = row.use.filter((u) => !!facts.resolve(cls, u));
    if (use.length || row.note) return { use, note: row.note };
  }
  return null;
}

// Annotations models invent, or carry over from Godot 3 keywords (`remote func`, `puppet var`).
const ANNOTATION_ROWS = [
  ['exports', ['@export']],
  ['exported', ['@export']],
  ['export_var', ['@export']],
  ['export_float', ['@export']],
  ['export_int', ['@export']],
  ['export_string', ['@export']],
  ['export_color', ['@export']],
  ['export_node', ['@export']],
  ['export_node_path', ['@export']],
  ['export_slider', ['@export_range']],
  ['export_number', ['@export_range']],
  ['export_dropdown', ['@export_enum']],
  ['export_options', ['@export_enum']],
  ['onload', ['@onready']],
  ['on_ready', ['@onready']],
  ['onready_var', ['@onready']],
  ['remote', ['@rpc']],
  ['puppet', ['@rpc']],
  ['master', ['@rpc']],
  ['remotesync', ['@rpc']],
  ['puppetsync', ['@rpc']],
  ['mastersync', ['@rpc']],
  ['sync', ['@rpc']],
  ['tool_script', ['@tool']],
  ['tooled', ['@tool']],
  ['icon_path', ['@icon']],
];

const BY_ANNOTATION = new Map(ANNOTATION_ROWS.map(([from, use]) => [from, use]));

/** Real annotations a made-up one most likely stands for, checked against the facts. */
export function annotationSuggestions(facts, name) {
  const use = (BY_ANNOTATION.get(name.replace(/^@/, '').toLowerCase()) ?? []).filter((u) => !!facts.annotation(u));
  return use.length ? use : facts.suggestAnnotation(name);
}

export const ANNOTATION_HINT_ROWS = ANNOTATION_ROWS;
