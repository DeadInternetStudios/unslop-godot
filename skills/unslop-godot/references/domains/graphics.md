# Graphics, cameras and shaders

Read this when the code touches `Camera2D`, `Camera3D`, drawing, particles, materials or shaders.

## Pixel-art settings the AI forgets

| Setting | Value |
|---|---|
| default texture filter | Nearest (Project Settings, Rendering, Textures, Canvas Textures) |
| stretch mode | `viewport` for a crisp low-resolution image, `canvas_items` for smoother movement and sharper UI |
| integer scaling | stretch scale mode `integer`, from 4.2 (`Window.content_scale_stretch`) |
| fonts | filter off and subpixel positioning off |
| camera | `Camera2D` with `position_smoothing_enabled` |

## Cameras

- `Camera2D` already has smoothing (`position_smoothing_enabled`, `position_smoothing_speed`), limits (`limit_left` and the others), drag margins and `offset`, which is what a shake changes. Code that lerps the camera position by hand (D003) is a copy of that.
- `Camera2D.current` is a Godot 3 property. A Godot 4 `Camera2D` has `enabled` and `make_current()`. `Camera3D.current` is still there.
- Godot 3's smoothing property was named `smoothing_enabled`.

## Order and tint

- `z_index` orders within one `CanvasLayer`, and `CanvasLayer.layer` orders whole layers. The range of `z_index` is -4096 to 4096. Huge values mean the layers were not used.
- `y_sort_enabled` on a `CanvasItem` replaces Godot 3's `YSort` node.
- `modulate` also tints the children. For a hit flash that must tint only the sprite, use `self_modulate`.

## Drawing

`_draw()` runs when the node asks for it. Call `queue_redraw()` when the data changes. Godot 3's `update()` is gone. Calling it every frame is only right for something that really moves every frame.

## Particles

- A one-shot effect: `one_shot = true`, then `emitting = true`, and free the node on `finished` (4.2 and newer; before that, a `Timer`).
- `GPUParticles2D` is costly on the Compatibility renderer and on the web. `CPUParticles2D` can be the better choice there.
- A particle system cannot be its own sub-emitter.

## Shaders

- A local variable in a shader that is not initialized holds garbage, unlike GDScript.
- Color textures and uniforms need the `source_color` hint, which replaces Godot 3's `hint_color`.
- Godot 3's built-ins moved: `SCREEN_TEXTURE` is a `hint_screen_texture` uniform, `WORLD_MATRIX` is `MODEL_MATRIX`, `CAMERA_MATRIX` is `INV_VIEW_MATRIX`.
- `RenderingServer.global_shader_parameter_get()` is slow, because it waits for the renderer.
- `light()` does not run when lighting is per vertex, which is the default on mobile.

## Renderer limits

SDFGI is Forward+ only, and many 3D effects are missing or different in Compatibility. Read the renderer from `project.godot` (`rendering/renderer/rendering_method`) before you suggest an effect, and do not suggest SDFGI for a web game.

## Stutter and cost

- The first use of a material or particle system can stutter while the shader compiles. Show a loading screen that draws each one once. From 4.4 the engine compiles pipelines ahead of time on Forward+ and Mobile, and `Performance.PIPELINE_COMPILATIONS_CANVAS` and the other monitors count them.
- Alpha-blended materials in 3D cost more and sort badly. Use alpha scissor, alpha hash or opaque where you can.
