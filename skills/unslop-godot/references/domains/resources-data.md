# Resources and data

Read this when the code uses `Resource`, `.tres` files, `preload`, `load`, stats or item data, or per-instance state.

## One object, many users

A resource is loaded once and shared. Every enemy that references `res://goblin_stats.tres` holds the same object, and so does every scene that uses the same `Texture2D`, `Shape2D` or `Material`.

- `resource_local_to_scene = true` gives each scene instance its own copy.
- `duplicate()` is shallow. Arrays, dictionaries and sub-resources inside are still shared. `duplicate(true)` also copies the sub-resources that live in the same file, and ones in other files stay shared. `duplicate_deep()` gives finer control from 4.5.
- A class defined inside another script cannot be the script of a resource. A custom resource needs its own file and a `class_name` to be chosen in the inspector or used as a type: `@export var stats: EnemyStats`.

## Changing a shared resource

This is the most common data bug in AI-written Godot code. Every goblin takes damage when one does.

```gdscript
@export var stats: EnemyStats

func take_damage(amount: int) -> void:
	stats.health -= amount
```

Three fixes:

- keep the run-time value on the node: `var health: int`, set from `stats.max_health` in `_ready()`
- copy the resource in `_ready()`: `stats = stats.duplicate()`
- mark the resource "Local to Scene" in the inspector

The same trap: shader parameters set on a material that many nodes share, `shape.size` on a shape every instance uses, and changes to a `Curve`, `Gradient` or `Theme` at run time. A change made to a shared resource in a `@tool` script can also be saved into the `.tres`.

## Data as a Resource

An item or enemy database made of `Node` scenes, or of dictionaries inside dictionaries in an autoload, loses typing, the inspector and `.tres` files. A `Resource` gives all three:

```gdscript
class_name ItemData
extends Resource

@export var id: StringName
@export var display_name: String
@export var icon: Texture2D
@export var max_stack: int = 1
```

A dictionary with a fixed shape that crosses several scripts (`{"name": ..., "dmg": ...}`) hides typos: `item["damge"]` is `null` and no error shows. This is a suggestion for new code, not a bug in code that works.

## preload and load

- `preload()` takes a constant path and loads when the script loads. Use it for what is always needed: `const BulletScene := preload("res://bullet.tscn")`.
- `load()` loads at that line. Use it for optional content. It does not belong in per-frame code.
- `const X = load("res://a.tres")` is an error, because `load` is not a constant expression.
- A preloaded default in an `@export var` is wasted, since the scene's own value replaces it. Give exports `null` as the default.
- `preload` pulls in everything the file uses. A big `preload` in a script that every scene uses slows the start.

## Loading a big scene

`load()` of a large scene on the main thread freezes the game. Use `ResourceLoader.load_threaded_request(path)`, poll `load_threaded_get_status(path, progress)` each frame for the bar, and take the result with `load_threaded_get(path)`, then `change_scene_to_packed()`.

## Reference cycles

Two `RefCounted` objects or resources that point at each other are never freed. Keep the back reference as `weakref(obj)`.
