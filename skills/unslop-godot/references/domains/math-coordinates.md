# Math and coordinates

Read this when the code rotates, aims, converts between spaces, wraps values or uses random numbers.

## Traps

- **Degrees and radians.** `rotation = 90` is 90 radians. Write `rotation = deg_to_rad(90)`, or `rotation_degrees = 90`. The angle functions all use radians.
- **The 2D Y axis points down.** `Vector2.UP` is `(0, -1)`. A jump is a negative `velocity.y`. Use `Vector2.UP` and `Vector2.DOWN`, not typed-in numbers.
- **3D forward is -Z.** `Vector3.FORWARD` is `(0, 0, -1)`, and `look_at()` points -Z at the target. Imported models often face +Z (`Vector3.MODEL_FRONT`, from 4.1). Rotate the model child instead of the parent.
- **Angles with `lerp`.** It turns the long way round at the wrap point. Use `lerp_angle()`, and `Quaternion.slerp()` or `Basis.slerp()` for 3D orientations.
- **Smooth turning.** `rotation = lerp_angle(rotation, target, 1.0 - exp(-turn_speed * delta))` is the same speed at any frame rate. `rotation += 0.1` is not (D001).
- **`look_at()` on a 2D sprite that faces up in the art.** It aligns +X with the target. Rotate the art, or add a quarter turn.
- **`angle_to_point()`.** Its direction is easy to get backwards. `(target - global_position).angle()` or `global_position.direction_to(target).angle()` says what it means.
- **`position` and `global_position`.** Under a parent that is moved or rotated they differ. Use `global_position` for aiming and spawning in the world, and `position` for layout inside the parent.
- **`%` with negative numbers keeps the sign.** `-1 % 4` is `-1`. For wrapping an index or an angle use `posmod()`, `fposmod()`, `wrapi()` or `wrapf()`.
- **`normalized()` of a zero vector is zero.** A "direction" that silently becomes zero. Check with `is_zero_approx()` where it matters.
- **Floats with `==`.** Use `is_equal_approx()`.
- **A `Basis` rotated again and again drifts** and gets skewed. Call `orthonormalized()` now and then, or build it again from angles.
- **Grid and tile math.** Use `Vector2i`, and `local_to_map()` and `map_to_local()` on the `TileMapLayer` (4.3 and newer) or the `TileMap`.
- **Units.** 2D is in pixels, and the default gravity is 980 pixels per second squared. 3D is in meters, with 9.8. Do not copy a 3D number into 2D (D006).

## Random numbers

- Godot 4 seeds the generator by itself. `randomize()` is not needed.
- A `RandomNumberGenerator` with a `seed` gives the same result every run. Use it for repeatable generation.
- `randi_range(a, b)` and `randf_range(a, b)` include both ends. `randi() % n` is from 0 to `n - 1`. Choose the one that fits an index.
