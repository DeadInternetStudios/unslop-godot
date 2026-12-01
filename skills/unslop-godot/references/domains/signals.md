# Signals and communication

Read this when the code declares, connects or emits signals, or when one node reaches into another.

## The syntax in Godot 4

```gdscript
signal died(enemy: Enemy)

died.emit(self)
died.connect(_on_died)
died.connect(_on_died.bind(id))
```

Godot 3's `connect("died", self, "_on_died")` does not work in Godot 4, because the second argument has to be a `Callable`. Rewrite it. `emit_signal("died", self)` is still valid, so leave it alone in a project that uses it everywhere.

Flags go in the third argument: `CONNECT_ONE_SHOT`, `CONNECT_DEFERRED`, `CONNECT_REFERENCE_COUNTED`. A connection to a method is removed when the object is freed. Editor connections are stored in the `.tscn` as `[connection ...]` lines.

## Mistakes

- **The handler does not take what the signal sends.** `body_entered` sends the body, so `func _on_body_entered():` with no parameter fails when the signal fires. `animation_finished` on an `AnimationPlayer` sends the animation name. `pressed` on a button sends nothing. Match the parameters, and prefix the ones you do not use with `_`.
- **A signal connected twice.** One connection in the editor and one in `_ready()` make the handler run twice. Connect in one place only. If a menu connects every time it opens, connect once in `_ready`, use `CONNECT_ONE_SHOT`, or test with `is_connected()`.
- **A connection to a function that does not exist.** An editor connection to a renamed or deleted method is dead and prints an error when the signal fires. The scan reports it (R005).
- **Emitting every frame.** `health_changed.emit(health)` in `_process` fires whether or not health changed. Emit from the setter, when the value changes.
- **A long path through the root.** `get_tree().root.get_node("Main/UI/HUD").update(...)` breaks when the tree changes. Let the node emit a signal, and let a common ancestor connect it to the HUD.

## Who talks to whom

| Relationship | Use |
|---|---|
| parent to its own child | a call on a typed reference |
| child to its parent or a node above | a signal |
| one to all nodes of a kind ("all enemies freeze") | a group: `get_tree().call_group("enemies", "freeze")` |
| sibling to sibling | the parent connects them in its `_ready()` |
| unrelated systems with many listeners (achievements, audio cues) | a small autoload that only declares signals |

An autoload used as an event bus for a parent talking to its own child is more indirection than it is worth.

## Lambdas

A lambda connected to a signal keeps the locals it used when it was made. Changing the local later does not change what the lambda sees (see `gdscript-traps.md`). A lambda that uses `self` is tied to the object that made it.
