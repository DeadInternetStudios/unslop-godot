// What a Godot 3 API became, for the names the class reference alone cannot explain.
//
// The Godot 3.6 class reference (facts/godot3.json.gz) says a name was real. It cannot say what
// to write instead, so the common ones are written down here. Each row is keyed by the Godot 3
// class that declared the name (`OS.window_size`), or a bare class name.
// `text` is the fix note: the instruction comes first, because reports cut the note after
// its first sentence. tests/godot3.test.mjs checks every key against the Godot 3.6 data and
// every Godot 4 name inside backticks against the facts.

const rows = [];
const add = (keys, text) => { for (const key of [].concat(keys)) rows.push({ key, text }); };

// ---- classes ----------------------------------------------------------------------------
add('File', 'Open files with `FileAccess.open(path, FileAccess.READ)` (or `FileAccess.WRITE`). It returns a `FileAccess`, or null when the file cannot be opened, and `FileAccess.get_open_error()` says why. The reading and writing methods keep their names: `get_as_text`, `get_line`, `store_string`.');
add('Directory', 'Open a folder with `DirAccess.open(path)`. It returns a `DirAccess`, or null when the folder cannot be opened, and `DirAccess.get_open_error()` says why. Listing keeps its shape: `list_dir_begin()`, then `get_next()` until it returns an empty string.');
add('ResourceInteractiveLoader', 'Ask for the file with `ResourceLoader.load_threaded_request(path)`, poll `ResourceLoader.load_threaded_get_status(path)`, and take the result with `ResourceLoader.load_threaded_get(path)`.');
add(['ProceduralSky', 'PanoramaSky'], 'Make a `Sky`, give it a `ProceduralSkyMaterial` or `PanoramaSkyMaterial` as its `sky_material`, and assign the `Sky` to the `Environment`.');
add('Navigation2D', 'Put a `NavigationRegion2D` over the walkable area and give the mover a `NavigationAgent2D`. To ask for a path directly, use `NavigationServer2D.map_get_path()`.');
add('Navigation', 'Put a `NavigationRegion3D` over the walkable area and give the mover a `NavigationAgent3D`. To ask for a path directly, use `NavigationServer3D.map_get_path()`.');
add('AnimationTreePlayer', 'Use an `AnimationTree` with an `AnimationNodeStateMachine`, and drive it through `AnimationTree.get("parameters/playback")`.');
add('JSONParseResult', 'Use `JSON.parse_string(text)`, which returns the parsed data or null. To read the error as well, make a `JSON` with `JSON.new()`, call `parse(text)` on it, and read its `data` and `get_error_message()`.');

// ---- OS: windows, screens, clock -------------------------------------------------------------
add(['OS.window_fullscreen', 'OS.set_window_fullscreen', 'OS.is_window_fullscreen'], 'Set `get_window().mode = Window.MODE_FULLSCREEN`, and `Window.MODE_WINDOWED` to leave it.');
add(['OS.window_maximized', 'OS.set_window_maximized', 'OS.is_window_maximized'], 'Set `get_window().mode = Window.MODE_MAXIMIZED`.');
add(['OS.window_minimized', 'OS.set_window_minimized', 'OS.is_window_minimized'], 'Set `get_window().mode = Window.MODE_MINIMIZED`.');
add(['OS.window_borderless', 'OS.set_borderless_window', 'OS.get_borderless_window'], 'Use `get_window().borderless`.');
add(['OS.window_resizable', 'OS.set_window_resizable', 'OS.is_window_resizable'], 'Use `get_window().unresizable`. It is the opposite way round: `true` means the user cannot resize.');
add(['OS.window_size', 'OS.get_window_size', 'OS.set_window_size', 'OS.get_real_window_size'], 'Use `get_window().size`.');
add(['OS.window_position', 'OS.get_window_position', 'OS.set_window_position'], 'Use `get_window().position`.');
add(['OS.min_window_size', 'OS.get_min_window_size', 'OS.set_min_window_size'], 'Use `get_window().min_size`.');
add(['OS.max_window_size', 'OS.get_max_window_size', 'OS.set_max_window_size'], 'Use `get_window().max_size`.');
add(['OS.window_per_pixel_transparency_enabled', 'OS.set_window_per_pixel_transparency_enabled', 'OS.get_window_per_pixel_transparency_enabled'], 'Use `get_window().transparent`, together with the project setting that allows transparent windows.');
add('OS.current_screen', 'Use `get_window().current_screen`.');
add('OS.set_window_title', 'Set `get_window().title`.');
add('OS.get_screen_size', 'Use `DisplayServer.screen_get_size()`.');
add('OS.get_screen_dpi', 'Use `DisplayServer.screen_get_dpi()`.');
add(['OS.vsync_enabled', 'OS.set_use_vsync', 'OS.is_vsync_enabled'], 'Use `DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_ENABLED)`, and `DisplayServer.VSYNC_DISABLED` to turn it off.');
add(['OS.clipboard', 'OS.get_clipboard', 'OS.set_clipboard'], 'Use `DisplayServer.clipboard_get()` and `DisplayServer.clipboard_set(text)`.');
add(['OS.keep_screen_on', 'OS.set_keep_screen_on', 'OS.is_keep_screen_on'], 'Use `DisplayServer.screen_set_keep_on(true)`.');
add('OS.has_touchscreen_ui_hint', 'Use `DisplayServer.is_touchscreen_available()`.');
add(['OS.get_system_time_msecs', 'OS.get_system_time_secs'], 'Use `Time.get_unix_time_from_system()` for the date and time (seconds, as a float), or `Time.get_ticks_msec()` for milliseconds since the game started.');

// ---- Engine, JSON, math --------------------------------------------------------------------------
add('Engine.editor_hint', 'Call `Engine.is_editor_hint()`. It is a method now, not a property.');
add('JSON.print', 'Use `JSON.stringify(value)`. Pass an indent string as the second argument for readable output.');
add(['Transform2D.xform', 'Transform2D.xform_inv', 'Transform.xform', 'Transform.xform_inv', 'Basis.xform', 'Basis.xform_inv', 'Quat.xform'], 'Multiply instead: `transform * vector` is what `transform.xform(vector)` was, and `vector * transform` is `transform.xform_inv(vector)`.');
add('@GDScript.ColorN', 'Use `Color("red")`, which takes the same names, or a constant such as `Color.RED`.');

// ---- Tween (a node in Godot 3) --------------------------------------------------------------------
add('Tween.start', 'Remove it. A `Tween` made with `create_tween()` starts by itself.');
add(['Tween.stop_all', 'Tween.remove_all', 'Tween.reset_all'], 'Keep the `Tween` you made with `create_tween()` in a variable and call `kill()` on it before making the next one.');
add(['Tween.tween_all_completed', 'Tween.tween_completed'], 'Connect to the `finished` signal of the `Tween`, or `await tween.finished`.');

// ---- physics bodies, camera, animation, UI ---------------------------------------------------------
add(['RigidBody2D.mode', 'RigidBody2D.set_mode', 'RigidBody2D.get_mode', 'RigidBody.mode', 'RigidBody.set_mode', 'RigidBody.get_mode'], 'Use `freeze` and `freeze_mode`: `freeze = true` is what `MODE_STATIC` was. A body you move by script is a `CharacterBody2D` or `CharacterBody3D`.');
add('Camera2D.current', 'Set `enabled = true`, and call `make_current()` to make this the active camera.');
add('Camera2D.rotating', 'Use `ignore_rotation`, which is the opposite way round: `rotating = false` is `ignore_rotation = true`.');
add('AnimationPlayer.playback_speed', 'Use `speed_scale`.');
add(['Label.align', 'Label.set_align', 'Label.get_align'], 'Use `horizontal_alignment`, set to `HORIZONTAL_ALIGNMENT_LEFT`, `HORIZONTAL_ALIGNMENT_CENTER`, `HORIZONTAL_ALIGNMENT_RIGHT` or `HORIZONTAL_ALIGNMENT_FILL`.');
add(['Label.valign', 'Label.set_valign', 'Label.get_valign'], 'Use `vertical_alignment`, set to `VERTICAL_ALIGNMENT_TOP`, `VERTICAL_ALIGNMENT_CENTER`, `VERTICAL_ALIGNMENT_BOTTOM` or `VERTICAL_ALIGNMENT_FILL`.');
add(['Label.ALIGN_LEFT', 'Label.ALIGN_CENTER', 'Label.ALIGN_RIGHT', 'Label.ALIGN_FILL'], 'Use the global `HORIZONTAL_ALIGNMENT_LEFT`, `HORIZONTAL_ALIGNMENT_CENTER`, `HORIZONTAL_ALIGNMENT_RIGHT` or `HORIZONTAL_ALIGNMENT_FILL`, and assign it to `horizontal_alignment`.');
add(['Label.VALIGN_TOP', 'Label.VALIGN_CENTER', 'Label.VALIGN_BOTTOM', 'Label.VALIGN_FILL'], 'Use the global `VERTICAL_ALIGNMENT_TOP`, `VERTICAL_ALIGNMENT_CENTER`, `VERTICAL_ALIGNMENT_BOTTOM` or `VERTICAL_ALIGNMENT_FILL`, and assign it to `vertical_alignment`.');

// ---- materials: a StandardMaterial3D still takes these names when a script sets them (docs/phase0.md 3e) ----
// Each is keyed twice: by Material3D, the Godot 3.6 class that declares it (what the lookup finds),
// and by SpatialMaterial, the class a script names (what a reader of the sheet searches for).
add(['SpatialMaterial.flags_unshaded', 'Material3D.flags_unshaded'], 'Set `shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED`. `SHADING_MODE_PER_PIXEL` is the normal lit mode.');
add(['SpatialMaterial.flags_transparent', 'Material3D.flags_transparent'], 'Set `transparency = BaseMaterial3D.TRANSPARENCY_ALPHA`.');
add(['SpatialMaterial.flags_vertex_lighting', 'Material3D.flags_vertex_lighting'], 'Set `shading_mode = BaseMaterial3D.SHADING_MODE_PER_VERTEX`.');
add(['SpatialMaterial.params_use_alpha_scissor', 'Material3D.params_use_alpha_scissor'], 'Set `transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR`.');

// ---- networking ----------------------------------------------------------------------------------
add(['SceneTree.network_peer', 'SceneTree.get_network_peer', 'SceneTree.set_network_peer'], 'Set `multiplayer.multiplayer_peer`.');
add('SceneTree.get_network_unique_id', 'Use `multiplayer.get_unique_id()`.');
add('SceneTree.is_network_server', 'Use `multiplayer.is_server()`.');
add('SceneTree.get_rpc_sender_id', 'Use `multiplayer.get_remote_sender_id()`.');
add(['Node.rpc_unreliable', 'Node.rpc_unreliable_id', 'Node.rset', 'Node.rset_id', 'Node.rset_unreliable', 'Node.rset_unreliable_id'], 'Mark the function with `@rpc("unreliable")` and call it with `rpc()` or `rpc_id()`. Properties are no longer sent by `rset`: put them in a `MultiplayerSynchronizer`.');

/**
 * The fix note for a Godot 3 name. `owner` is the Godot 3 class that declared it, or null;
 * `name` is the member or class. Null when nothing is written down for it.
 */
export function adviceFor(owner, name) {
  const key = owner ? `${owner}.${name}` : name;
  return rows.find((r) => r.key === key)?.text ?? null;
}

export const ADVICE_ROWS = rows;
