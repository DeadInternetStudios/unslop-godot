# Physics and movement

Read this when the code moves a body, reads collisions, sets layers or masks, or runs a physics query.

## Which body

| Body | It moves by | Common mistake |
|---|---|---|
| `StaticBody2D`, `StaticBody3D` | it does not move | moving it from code. Use `AnimatableBody2D` or `AnimatableBody3D` for platforms and doors that must carry others. |
| `CharacterBody2D`, `CharacterBody3D` | `velocity` and `move_and_slide()` | Godot 3's `move_and_slide(velocity)`, delta applied twice, moving in `_process` |
| `RigidBody2D`, `RigidBody3D` | the physics engine | writing `position` every frame. Godot 3's `mode` is `freeze` and `freeze_mode` now. |
| `Area2D`, `Area3D` | it only detects | changing `monitoring` inside a callback (R001) |

## The character loop

Gravity, then jump, then sideways movement, then `move_and_slide()`:

```gdscript
func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y += gravity * delta
	if Input.is_action_just_pressed("jump") and is_on_floor():
		velocity.y = jump_velocity
	velocity.x = Input.get_axis("move_left", "move_right") * speed
	move_and_slide()
```

- `move_and_slide()` takes no arguments in Godot 4 and reads `velocity`. It uses the physics step itself, so `velocity` is not multiplied by `delta` before it. Only the gravity step is. `move_and_collide(velocity * delta)` is correct and takes `delta`.
- Overwriting `velocity` every frame (`velocity = Vector2(dir * speed, 0)`) wipes gravity. Set only the axis you mean to.
- `is_on_floor()` is valid after `move_and_slide()` for the frame. Before it, it holds the last frame's value.
- A top-down game sets `motion_mode` to `MOTION_MODE_FLOATING`, otherwise floor and wall logic applies sideways.
- Settings that replaced Godot 3 arguments: `up_direction`, `floor_snap_length`, `floor_max_angle`, `floor_stop_on_slope`.
- Reading `Input.is_action_just_pressed()` in `_physics_process` is fine. Do not rewrite it.

## Layers and masks

A layer says what a body is. A mask says what it looks at. An area sees a body when the body's layer is in the area's mask.

`collision_layer = 3` sets layers 1 and 2, because the value is a bit mask. To say "layer 3", write:

```gdscript
collision_layer = 0
set_collision_layer_value(3, true)
```

## Physics state in callbacks

Inside a signal such as `body_entered`, the physics space is locked. Changing a shape, `disabled`, `monitoring` or a body's collision settings there fails or is delayed. Use `set_deferred("monitoring", false)` or `call_deferred(...)` (R001).

## Mistakes the docs warn about

- **Scale.** Physics bodies and collision shapes do not support scale. Change the shape's size and scale only the visual node.
- **Tunneling.** Fast bodies pass through thin walls. Use continuous collision detection on the rigid body, thicker walls, or a ray or shape cast from the last position to the new one each step.
- **Moving a rigid body by position.** It fights the solver. Use `apply_central_impulse()` or `apply_central_force()`, and to teleport set the transform in `_integrate_forces()`.
- **Overlaps right after a move.** `get_overlapping_bodies()` is updated once per physics step. Use `body_entered` or wait for `physics_frame`.
- **Space queries.** `intersect_ray()` runs in `_physics_process`, takes a `PhysicsRayQueryParameters2D` made with `create(from, to)` in Godot 4, and does not take Godot 3's positional arguments (V005). A `RayCast2D` node does the same for a check that lasts.
- **Jitter.** Physics at 60 Hz on a screen at another rate shows as stutter. Physics interpolation (2D from 4.3, 3D from 4.4) is the fix. After a teleport call `reset_physics_interpolation()`.
- **Determinism.** Godot physics is not deterministic. Do not build replay or lockstep on it.
- **Cylinders** are unreliable in GodotPhysics3D. Use a capsule or a box, or switch to Jolt (built in from 4.4).
