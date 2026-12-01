// What goes into references/version-cheatsheet.md. The names and the notes are chosen here;
// the version each one arrived in (or left, or was deprecated in) is read from the facts by
// tools/build-versions.mjs, never typed. Names inside backticks in `use` are checked against
// the facts too, so a note cannot send a reader to something that does not exist.

/** APIs that a model trained on the newest docs may use in an older project. */
export const ADDED = [
  { symbol: 'Node.is_node_ready', what: 'true once `_ready` has run' },
  { symbol: 'NavigationAgent2D.velocity', what: 'the agent\'s velocity as a property', use: 'Call `set_velocity()` instead.' },
  { symbol: 'Node3D.global_basis', what: 'the basis of the global transform', use: 'Read `global_transform` and take its `basis`.' },
  { symbol: 'AnimationMixer', what: 'the base class of AnimationPlayer and AnimationTree', use: 'Name `AnimationPlayer` or `AnimationTree`.' },
  { symbol: 'GPUParticles2D.finished', what: 'signal for the end of a one-shot burst' },
  { symbol: 'Node.get_tree_string', what: 'the scene tree as a string' },
  { symbol: 'TileMapLayer', what: 'one layer of a tile map, as its own node', use: 'Use `TileMap`, which holds the layers itself.' },
  { symbol: 'Parallax2D', what: 'parallax scrolling without a ParallaxBackground', use: 'Use `ParallaxBackground` with a `ParallaxLayer` child.' },
  { symbol: 'CharacterBody2D.get_gravity', what: 'the gravity that applies to the body', use: 'Read the project setting with `ProjectSettings.get_setting()`.' },
  { symbol: 'Node.physics_interpolation_mode', what: 'smooth physics bodies between ticks' },
  { symbol: 'Node.reset_physics_interpolation', what: 'cancel the smoothing for one frame, after a teleport' },
  { symbol: 'InputEventMouseMotion.screen_relative', what: 'mouse movement in screen pixels', use: 'Read `relative`.' },
  { symbol: 'Input.get_last_mouse_screen_velocity', what: 'mouse velocity in screen pixels', use: 'Call `get_last_mouse_velocity()`.' },
  { symbol: 'Node.auto_translate_mode', what: 'whether a node translates its text' },
  { symbol: 'AudioStreamPlayer.playback_type', what: 'sample or stream playback, which matters on the web' },
  { symbol: 'Dictionary.get_or_add', what: 'read a key, adding a default when it is missing' },
  { symbol: 'Dictionary.merged', what: 'a new dictionary made of two', use: 'Call `duplicate()`, then `merge()`.' },
  { symbol: 'InputEventScreenDrag.screen_relative', what: 'touch drag in screen pixels', use: 'Read `relative`.' },
  { symbol: '@GDScript.@export_custom', what: 'an export with a hand-written property hint' },
  { symbol: '@GDScript.@export_storage', what: 'save a variable without showing it in the inspector' },
  { symbol: 'AudioStreamPlayer.volume_linear', what: 'volume as a 0 to 1 number', use: 'Set `volume_db`, using `linear_to_db()`.' },
  { symbol: 'AudioServer.set_bus_volume_linear', what: 'bus volume as a 0 to 1 number', use: 'Call `set_bus_volume_db()`, using `linear_to_db()`.' },
  { symbol: 'Array.find_custom', what: 'find the first element a callable accepts' },
  { symbol: 'Tween.tween_subtween', what: 'play one tween inside another' },
  { symbol: 'Tween.set_ignore_time_scale', what: 'a tween that ignores Engine.time_scale' },
  { symbol: 'ResourceLoader.list_directory', what: 'list a folder in `res://`', use: 'Use `DirAccess`.' },
  { symbol: 'JSON.from_native', what: 'turn any Variant into JSON-safe data' },
  { symbol: 'String.is_valid_ascii_identifier', what: 'is this a valid identifier' },
  { symbol: '@GDScript.@export_tool_button', what: 'a button in the inspector for a tool script' },
  { symbol: '@GDScript.@warning_ignore_start', what: 'silence a warning for a block of lines' },
  { symbol: '@GDScript.@abstract', what: 'mark a class or method as abstract' },
  { symbol: '@GDScript.@export_file_path', what: 'an export that stores a file path' },
  { symbol: 'FoldableContainer', what: 'a container whose content folds away' },
  { symbol: 'Resource.duplicate_deep', what: 'duplicate a resource and the resources inside it', use: 'Call `duplicate()` with `true`.' },
  { symbol: 'Control.mouse_behavior_recursive', what: 'mouse filtering for a whole subtree' },
  { symbol: 'Control.accessibility_name', what: 'the name a screen reader says' },
  { symbol: 'Camera2D.limit_enabled', what: 'turn the camera limits on or off together' },
  { symbol: 'Logger', what: 'a hook for the engine\'s own log messages' },
  { symbol: 'SceneTree.change_scene_to_node', what: 'change the scene to a node you built' },
  { symbol: 'AwaitTweener', what: 'wait for a signal inside a tween' },
];

/** Names that left the engine, which code written for an older version may still use. */
export const GONE = [
  { symbol: 'Node.get_rpc_config', what: 'the RPC settings of a node', use: 'Call `get_node_rpc_config()`.' },
  { symbol: 'NavigationAgent3D.ignore_y', what: 'ignore the height when pathing' },
  { symbol: 'AudioEffectSpectrumAnalyzer.tap_back_pos', what: 'a spectrum analyzer setting' },
];

/** Names that still work and that the class reference marks as deprecated. */
export const DEPRECATED = [
  { symbol: 'TileMap', what: 'a tile map with its layers inside', use: 'Use `TileMapLayer`.' },
  { symbol: 'ParallaxBackground', what: 'a parallax root node', use: 'Use `Parallax2D`.' },
  { symbol: 'String.is_valid_identifier', what: 'is this a valid identifier', use: 'Call `is_valid_ascii_identifier()`.' },
  { symbol: 'Control.auto_translate', what: 'whether a control translates its text', use: 'Set `auto_translate_mode`.' },
];

/** Names that moved to another class and still work through the old one. Only the facts say where. */
export const MOVED = [
  { symbol: 'AnimationPlayer.animation_finished', what: 'signal for the end of an animation' },
  { symbol: 'AnimationTree.active', what: 'turn the animation tree on' },
];
