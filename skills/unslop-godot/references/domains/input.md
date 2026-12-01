# Input

Read this when the code reads keys, mouse, touch or a gamepad.

## Where to read it

Godot hands an event to `_input()` first, then to the GUI (`_gui_input`), then to `_shortcut_input()`, `_unhandled_key_input()` and `_unhandled_input()`. Any stage can stop the event with `get_viewport().set_input_as_handled()`. A `Control` uses `accept_event()`.

| Kind of input | Where |
|---|---|
| held keys and sticks (movement) | poll in `_physics_process` with `Input.get_vector()` or `Input.get_axis()` |
| one-shot actions (jump, shoot, interact) | `_unhandled_input(event)` with `event.is_action_pressed("jump")`, or `Input.is_action_just_pressed()` in `_physics_process` |
| menus and buttons | the control's own signals |
| hotkeys that must work over the UI (pause, debug console) | `_input()` or `_shortcut_input()` |
| mouse look | `_unhandled_input` with `InputEventMouseMotion` |

## Mistakes

- **Gameplay in `_input()`.** A click on a Resume button also reaches `_input`, so it also fires the weapon. Use `_unhandled_input()`. The GUI gets the event first there and keeps the clicks it uses.
- **An action the Input Map does not have.** `Input.is_action_pressed("shoot")` on an action that is not defined errors at run time. The scan reports it (R002). Tell the user which action to add in Project Settings, and which key to give it. Do not add input actions to `project.godot` without asking.
- **Raw keys.** `Input.is_key_pressed(KEY_SPACE)` and `event.keycode == KEY_W` cannot be remapped, miss the gamepad and break on other keyboard layouts. Use actions. If a raw key is needed, `physical_keycode` is the position on the keyboard.
- **`ui_left`, `ui_accept` for gameplay.** They exist in every project, which is why they get used. They are for moving focus in menus. Give gameplay its own actions.
- **The wrong mouse position.** `get_viewport().get_mouse_position()` is a position in the viewport. `get_global_mouse_position()` on a `CanvasItem` is a position in the world and follows the `Camera2D`. In a scrolling game, aiming with the first one drifts as the camera moves.

```gdscript
look_at(get_global_mouse_position())
```

- **Mouse look times `delta`.** `InputEventMouseMotion.relative` is already the distance since the last event. Multiplying by `delta` ties the sensitivity to the frame rate. With a stretched viewport use `screen_relative` (from 4.3).
- **Diagonals are faster.** `Vector2(get_axis(...), get_axis(...)) * speed` is about 1.4 times as fast on a diagonal. `Input.get_vector("left", "right", "up", "down")` limits the length and takes a deadzone.
- **Raw gamepad axes.** `Input.get_joy_axis()` drifts without a deadzone. Use actions, or `get_vector()` with a deadzone.
- **Touch.** Touch arrives as `InputEventScreenTouch` and `InputEventScreenDrag`. The project setting `emulate_mouse_from_touch` lets one finger act as a mouse, which is enough for simple clicks. A joystick and a button used at the same time need the touch events.
- **Remapping that is not saved.** A screen that changes the `InputMap` at run time has to save the events and apply them again at start.

## Look-alikes that are right

- `Input.is_action_just_pressed()` in `_physics_process`. Godot tracks it for the physics frame there.
- Polling in `_process` and moving in `_physics_process`, as long as the movement itself happens in the physics callback.
