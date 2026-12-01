# UI with Control nodes

Read this when the code builds a HUD, menu, overlay or any `Control`.

## Layout

- **Containers place their children.** `VBoxContainer`, `HBoxContainer`, `GridContainer`, `MarginContainer`, `CenterContainer`, `PanelContainer` and `ScrollContainer` set the position and size of what is inside them. A `position` or `size` set by hand on such a child is undone at the next layout pass. Use `size_flags_horizontal`, `size_flags_vertical` and `custom_minimum_size`, a spacer, or move the node out of the container.
- **Outside a container,** use anchors and offsets (`set_anchors_preset()`).
- **A HUD goes under a `CanvasLayer`.** A `Control` that is a child of the level moves with the `Camera2D`.
- **Size is final after layout.** Reading `size` in `_ready()` can give the size from before layout. Use the `resized` signal, or wait one frame with `await get_tree().process_frame`.

## Full-screen overlays eat clicks

A `ColorRect` that covers the screen for a fade or a flash is `MOUSE_FILTER_STOP` by default. Nothing below it gets a click, even when it is fully transparent, and in a game it also keeps clicks from `_unhandled_input`.

```gdscript
fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
```

Defaults: `Control`, `ColorRect`, `Panel` and `Button` stop the mouse. `Container` and `TextureRect` let it pass. `Label` ignores it. `PanelContainer` stops it again. From 4.5 `mouse_behavior_recursive` also takes part, and `get_mouse_filter_with_override()` gives the filter that counts.

## Text

- `RichTextLabel`: setting or appending to `text` erases what `append_text()`, `push_*()` and `pop()` built. Pick one way per label.
- A `Label` is translated when a translation exists. Do not wrap its text in `tr()` as well. Wrap strings that code builds. The property is `auto_translate_mode` from 4.3 and `auto_translate` before.

## Pixel art looks blurry

In Godot 4 filtering is set where a texture is used: the node's `texture_filter` or the project setting `rendering/textures/canvas_textures/default_texture_filter`. The default is Linear. Godot 3's "Filter" import flag does not do this any more. Pixel fonts also need subpixel positioning off.

## Keyboard and gamepad

A menu needs a focused control. Call `grab_focus()` on the first button when the menu opens, and set `focus_neighbor_*` where the automatic choice is wrong. A mouse-only menu cannot be used with a pad.

## Scaling

A game with fixed pixel sizes and stretch mode `disabled` breaks on another screen size. For most games, set stretch mode to `canvas_items` with a base size of 1920 by 1080 on desktop or 1280 by 720 for mobile in landscape. Pixel art uses `viewport`.

## Smells (not bugs)

- Dozens of `add_theme_color_override()` calls repeated across scripts. A `Theme` resource or theme type variations does it once.
- UI scripts that compute damage or edit save files. A UI listens to signals and calls methods. It does not hold the rules of the game.
