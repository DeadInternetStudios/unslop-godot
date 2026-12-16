---
description: Play a scene at two frame rates and two physics rates and see what moves differently
argument-hint: "[scene, e.g. res://level.tscn]"
---

Use the unslop-godot skill to run `probe` on $ARGUMENTS. When that is empty, probe the main scene. The probe executes game code on a temporary copy. Only run it when you trust the project and its configured engine.

Add `--actions move_right:0-2` when the scene needs a key held to do anything. Report each node that ended up somewhere else, and the rule that likely explains it. A node marked unclear is not a fault. When the engine check is unavailable, say so and do not start Godot yourself.
