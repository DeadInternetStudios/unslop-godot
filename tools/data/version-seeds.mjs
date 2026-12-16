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
  { symbol: 'Trail3D', what: 'a ribbon mesh that follows a moving node, for sword arcs and motion trails' },
  { symbol: 'TabBar.tab_sizing', what: 'one width rule for every tab' },
  { symbol: 'Label.resize_font_to_fit', what: 'shrink the font until the text fits the control' },
  { symbol: 'FuzzySearch', what: 'match a query against a list of names, typos and all' },
  { symbol: 'VisualShaderGroup', what: 'a group of shader nodes collapsed into one block' },
  { symbol: 'TextureStreaming', what: 'stream mip levels from disk instead of loading the whole texture', use: 'Load the texture whole with `ResourceLoader.load()`.' },
  { symbol: 'SpinBox.format', what: 'the text a spin box shows, built from a format string', use: 'Replaces `prefix` and `suffix`.' },
  { symbol: 'Control.add_theme_sound_override', what: 'give one control its own UI sound' },
  { symbol: 'XRServer.TRACKER_CAMERA', what: 'the camera pose the engine tracks for XR', use: 'Replaces `XRServer.TRACKER_HEAD`.' },
  { symbol: 'XRInterface.get_camera_offsets', what: 'the eye offsets and lens values an XR view needs', use: 'Replaces `XRInterface.get_transform_for_view`.' },
  { symbol: 'Input.is_joy_motion_sensors_auto_calibration_enabled', what: 'whether the engine auto-calibrates joypad gyro sensors' },
  { symbol: 'Input.set_joy_motion_sensors_auto_calibration_enabled', what: 'turn joypad gyro auto-calibration off or on', use: 'Calibrating is on by default; pass `false` to hold the last reading.' },
  { symbol: 'Input.get_joy_num_touchpads', what: 'how many touchpads a joypad has' },
];

/**
 * Godot 4.8 migration notes the class reference cannot say: breaking changes where the
 * name still resolves in older versions a model was trained on, plus behaviour changes
 * with no name change at all. Each entry is checked against the facts where the facts
 * can check it (build-versions.mjs: the symbol must exist in the stated version, names
 * in `use` must exist in the current facts). Hand-written prose lives here, not in the
 * generated cheat sheet.
 */
export const MIGRATION_48 = [
  // tools/probes/scene-version.gd saves a manual triangle and reloads it without the resource cache.
  { symbol: 'AnimationNodeBlendSpace2D.triangles', what: 'the blend-space triangulation', use: 'Keep saved triangles. Godot 4.8 preserved a manual triangle with `auto_triangles` off. Check `get_triangle_count()` before calling `add_triangle()`.' },
  { symbol: 'Image.compress', what: 'compress an image', use: 'The third argument is now called profile, not astc_format. Positional calls are unchanged.' },
  { symbol: 'Image.compress_from_channels', what: 'compress an image from separate channels', use: 'The third argument is now called profile, not astc_format. Positional calls are unchanged.' },
  { symbol: 'DisplayServer.orientation_changed', what: 'a signal that the display orientation changed', use: 'The argument is now a DisplayServer sensor orientation (for example `DisplayServer.SENSOR_ORIENTATION_PORTRAIT`), not an int.' },
  { symbol: 'ScriptEditor', what: 'the script editor panel', use: 'ScriptEditor now extends `EditorDock`, not `PanelContainer`. Editor plugins that assumed a panel break.' },
  { symbol: 'ClassDB.can_instantiate', what: 'whether a class can be instantiated', use: 'Global class scripts no longer count. Use `ProjectSettings.get_global_class_list()` to list them.' },
  { symbol: 'Node3D._enter_world', what: 'a virtual called when a 3D node enters the world', use: 'Removed. Use the `NOTIFICATION_ENTER_WORLD` notification instead.', historical: true },
  { symbol: 'Node3D._exit_world', what: 'a virtual called when a 3D node leaves the world', use: 'Removed. Use the `NOTIFICATION_EXIT_WORLD` notification instead.', historical: true },
  { symbol: 'ProjectSettings.display/window/size/enable_toggle_fullscreen_shortcut', what: 'a project setting for the built-in fullscreen toggle', use: 'The `ui_toggle_fullscreen` shortcut (Alt+Enter, on by default) toggles fullscreen. Set this to `false` to keep a custom toggle.', historicalNames: ['ui_toggle_fullscreen'] },
];

/** Names that left the engine, which code written for an older version may still use. */
export const GONE = [
  { symbol: 'GDScriptTextDocument.codeLens', what: 'a code lens stub; it was never implemented', use: 'Nothing replaces it.' },
  { symbol: 'GDScriptTextDocument.colorPresentation', what: 'a color presentation stub; it was never implemented', use: 'Nothing replaces it.' },
  { symbol: 'GDScriptTextDocument.foldingRange', what: 'a folding range stub; it was never implemented', use: 'Nothing replaces it.' },
  { symbol: 'Node.get_rpc_config', what: 'the RPC settings of a node', use: 'Call `get_node_rpc_config()`.' },
  { symbol: 'NavigationAgent3D.ignore_y', what: 'ignore the height when pathing' },
  { symbol: 'AudioEffectSpectrumAnalyzer.tap_back_pos', what: 'a spectrum analyzer setting' },
];

/** Names that still work and that the class reference marks as deprecated. */
export const DEPRECATED = [
  { symbol: 'XRInterfaceExtension._get_transform_for_view', what: 'XR extension hook for view poses', use: 'Implement `_get_camera_offsets`.' },
  { symbol: 'XRServer.TRACKER_HEAD', what: 'the old head tracker name', use: 'Use `XRServer.TRACKER_CAMERA`.' },
  { symbol: 'XRInterface.get_transform_for_view', what: 'read an XR view pose from the interface', use: 'Use `XRInterface.get_camera_offsets`.' },
  { symbol: 'XRInterfaceExtension._get_projection_for_view', what: 'XR extension hook for projections', use: 'Implement `_get_camera_projections`.' },
  { symbol: 'TileMap', what: 'a tile map with its layers inside', use: 'Use `TileMapLayer`.' },
  { symbol: 'ParallaxBackground', what: 'a parallax root node', use: 'Use `Parallax2D`.' },
  { symbol: 'String.is_valid_identifier', what: 'is this a valid identifier', use: 'Call `is_valid_ascii_identifier()`.' },
  { symbol: 'Control.auto_translate', what: 'whether a control translates its text', use: 'Set `auto_translate_mode`.' },
  { symbol: 'SpinBox.prefix', what: 'text before the number', use: 'Set `format`.' },
  { symbol: 'SpinBox.suffix', what: 'text after the number', use: 'Set `format`.' },
  { symbol: 'EditorPlugin._has_main_screen', what: 'whether the plugin owns a main screen', use: 'Call `add_dock()` with an `EditorDock`.' },
  { symbol: 'EditorInterface.get_editor_main_screen', what: 'the editor\'s main screen', use: 'Call `get_dock_by_name()` and `EditorDock.make_visible()`.' },
  { symbol: 'XRInterface.get_projection_for_view', what: 'the projection matrix of one eye', use: 'Call `get_camera_projections()`.' },
  { symbol: 'AESContext.get_iv_state', what: 'the IV state of the context', use: 'Keep the IV you passed to `start()`.' },
];

/** Names that moved to another class and still work through the old one. Only the facts say where. */
export const MOVED = [
  { symbol: 'AnimationPlayer.animation_finished', what: 'signal for the end of an animation' },
  { symbol: 'AnimationTree.active', what: 'turn the animation tree on' },
];
