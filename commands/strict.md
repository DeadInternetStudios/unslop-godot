---
description: Check a Godot project with the engine's stricter warnings turned on
argument-hint: "[project folder]"
---

Use the unslop-godot skill on $ARGUMENTS. When that is empty, use the project you are working in. Change nothing.

Run `scan`, then `check --strict`. The strict check turns on engine warnings that a normal run keeps quiet: a property or method used on a value whose type is too general to have it (`var n: Node`, then `n.health`), an argument whose type does not fit, an `await` that is missing or pointless, and a lambda that captures a variable which is reassigned later. When `version` says the engine check is unavailable, say so and stop after the scan.

Only run the engine on a trusted project with a trusted binary. List what `--strict` added to the plain check, so the person can decide how much of it they want.
