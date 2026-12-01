// Godot 3 names the engine's rename tables miss or handle with code. Each row
// is checked against the facts for the project's version like the engine's own
// rows, and the tests fail if a replacement does not exist.

const TEXT = ['String', 'StringName', 'NodePath', 'Array', 'Dictionary', 'PackedByteArray', 'PackedInt32Array', 'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array', 'PackedStringArray', 'PackedVector2Array', 'PackedVector3Array', 'PackedColorArray'];

export const EXTRA = {
  /** Method renames that are only right on the listed receiver classes. */
  function: [
    { from: 'instance', to: 'instantiate', receivers: ['PackedScene'], note: 'PackedScene.instance() is instantiate() in Godot 4.' },
    { from: 'empty', to: 'is_empty', receivers: TEXT, note: 'empty() became is_empty().' },
    { from: 'update', to: 'queue_redraw', receivers: ['CanvasItem'], note: 'CanvasItem.update() is queue_redraw() in Godot 4.' },
  ],
  /** Methods that moved to another singleton: OS.get_ticks_msec() is Time.get_ticks_msec(). */
  moved: [
    { cls: 'OS', from: 'get_ticks_msec', toCls: 'Time', to: 'get_ticks_msec' },
    { cls: 'OS', from: 'get_ticks_usec', toCls: 'Time', to: 'get_ticks_usec' },
    { cls: 'OS', from: 'get_unix_time', toCls: 'Time', to: 'get_unix_time_from_system' },
    { cls: 'OS', from: 'get_datetime', toCls: 'Time', to: 'get_datetime_dict_from_system' },
    { cls: 'OS', from: 'get_date', toCls: 'Time', to: 'get_date_dict_from_system' },
    { cls: 'OS', from: 'get_time', toCls: 'Time', to: 'get_time_dict_from_system' },
  ],
  /** Global functions that are gone with no one-to-one name. */
  gone: [
    { from: 'parse_json', advice: 'parse_json() is gone. Use JSON.parse_string(text) for a quick parse, or a JSON instance when you need the error.' },
    { from: 'to_json', advice: 'to_json() is gone. Use JSON.stringify(value).' },
    { from: 'validate_json', advice: 'validate_json() is gone. Create a JSON instance, call parse(text) and check the Error it returns.' },
  ],
  /** Global constants the engine table has backwards or lacks. */
  enum: [
    { from: 'MARGIN_LEFT', to: 'SIDE_LEFT' },
    { from: 'MARGIN_TOP', to: 'SIDE_TOP' },
    { from: 'MARGIN_RIGHT', to: 'SIDE_RIGHT' },
    { from: 'MARGIN_BOTTOM', to: 'SIDE_BOTTOM' },
  ],
};
