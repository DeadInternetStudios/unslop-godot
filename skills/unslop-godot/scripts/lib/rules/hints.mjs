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
