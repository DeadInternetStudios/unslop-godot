# Navigation

Read this when the code uses `NavigationAgent2D`, `NavigationAgent3D`, `NavigationRegion2D`, `NavigationRegion3D` or `NavigationServer2D` and `NavigationServer3D`.

## The first frame

On the first frame the navigation map has not synced, and path queries come back empty. An agent that gets its `target_position` in `_ready()` does not move. Wait for the map:

```gdscript
func _ready() -> void:
	actor_setup.call_deferred()

func actor_setup() -> void:
	await get_tree().physics_frame
	nav_agent.target_position = target.global_position
```

A query can also be guarded with `NavigationServer2D.map_get_iteration_id(map) == 0`. That function exists from 4.3.

## The loop

In `_physics_process`: stop when `nav_agent.is_navigation_finished()` is true. Otherwise ask for `get_next_path_position()` once, steer toward it and call `move_and_slide()`.

With avoidance on, do not move directly. Give the wanted velocity to `nav_agent.set_velocity(v)` and move in the handler of `velocity_computed(safe_velocity)`.

Usual mistakes:

- calling `get_next_path_position()` several times in one frame
- never checking `is_navigation_finished()`, so the agent jitters at the target
- a `target_desired_distance` that is too small for the agent's speed, so it overshoots and circles

## Cost

- Setting `target_position` every physics frame for a moving target repaths every frame. Update it every 0.2 to 0.5 seconds with a `Timer`, or when the target has moved far enough.
- Changing navigation layers does not change paths that exist. Ask for the path again.

## Geometry

- Do not scale the nodes that hold navigation geometry. Bake at the real size. A navigation mesh has no scale, and scaling a region does not update it.
- Baking at run time from visual meshes stalls the renderer. Bake from physics shapes. A very small cell size can freeze the game.
- 2D navigation meshes cannot be stacked on one map. Overlapping regions break path finding. Use separate maps or navigation layers.
