# Performance

Read this when the user says the game is slow, or the AI "optimized" something.

## The rule

Measure, then change. AI assistants add object pools, caches and thread code for ten sprites, and most of it makes the game harder to fix without making it faster. A correctness bug always comes before a performance finding. A performance finding is advice unless the pattern is plainly bad (a `load()` inside per-frame code for many nodes). Name the tool that measures it.

## Frame budgets

60 FPS leaves 16.7 ms for everything: scripts, physics, rendering and the engine. 120 FPS leaves 8.3 ms and 30 FPS leaves 33.3 ms. A physics step that takes longer than a step starts the "spiral of death", where the frame rate falls to 1 or 2.

## How to measure

- Debugger, Profiler tab: time per script function, physics and process totals.
- Debugger, Visual Profiler: rendering on the CPU and GPU. It does not include scripts.
- Debugger, Monitors: FPS, object, node and orphan counts, draw calls, video memory. `Performance.get_monitor()` gives the same numbers in code, such as `TIME_PROCESS`, `OBJECT_NODE_COUNT` and `RENDER_TOTAL_DRAW_CALLS_IN_FRAME`.
- A micro-benchmark with `Time.get_ticks_usec()` averaged over a thousand runs or more.

## Scripts and the tree

- `get_node()`, `$`, `find_child()` and `get_nodes_in_group()` inside `_process` matter with many instances or deep searches. One `$Sprite` per frame on the player does not. Cache with `@onready`.
- `load()` inside per-frame code or loops is always bad. Use `preload` or cache once.
- Allocating arrays, dictionaries, strings or objects every frame in hot code. Reuse buffers.
- Every node running `_process` while idle, with thousands of nodes. Use `set_process(false)`, signals and timers.
- Counting frames for timers on many nodes. A `Timer` node does it.
- Enemies far off screen at full speed: `VisibleOnScreenEnabler2D` or `VisibleOnScreenEnabler3D`.
- Thousands of nodes for tiles, bullets or particles: `TileMapLayer`, `MultiMeshInstance2D`, GPU particles.
- Untyped code in tight numeric loops, and big plain `Array`s of numbers: static typing and `PackedFloat32Array` or `PackedVector2Array` help.
- **Do not "fix" `for i in range(n)`.** It does not build an array.
- Dictionary keys by string in very hot code: `StringName` keys (`&"name"`).

## Physics

- Complex concave or generated shapes on moving bodies: use boxes, capsules and spheres.
- Everything on layer 1 colliding with everything: use layers and masks.
- `Area2D` with `monitoring` on that nobody listens to.
- Hundreds of `RayCast2D` nodes, or space queries every frame.
- A higher physics tick rate for "smoothness": keep 60 Hz and use physics interpolation.
- Many rigid bodies that never sleep: keep `can_sleep` on.

## Rendering

- Many draw calls in 2D: share textures (atlases) and materials.
- Thousands of the same mesh or sprite: `MultiMeshInstance3D` or `MultiMeshInstance2D`.
- Overdraw: big transparent sprites, stacked full-screen effects.
- Many shadow-casting lights, area lights. Bake static light with `LightmapGI`.
- Big 3D levels without occlusion culling or visibility ranges.
- Heavy post-processing on mobile or the web.
- Reading from the GPU in gameplay (`get_image()` every frame).

## Memory

Orphan nodes, `RefCounted` cycles, big resources kept in an autoload for ever, and everything preloaded at the start.

## Pools and servers

Instancing a small scene is fast. A pool adds stale-state bugs and signals connected twice. Suggest one only when the profiler shows instancing and freeing as the cost: many bullets per second with particles, big scenes in bursts. The `RenderingServer` and `PhysicsServer2D` skip nodes for extreme counts, at the cost of managing resource ids yourself. They are the last resort, for a measured bottleneck.
