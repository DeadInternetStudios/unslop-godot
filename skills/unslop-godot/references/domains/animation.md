# Animation and tweens

Read this when the code plays animations, creates tweens or waits for `animation_finished`.

## Which tool

| Need | Use |
|---|---|
| frame-by-frame sprite animation | `AnimatedSprite2D` with `SpriteFrames` |
| properties over time, method calls, sounds in sync | `AnimationPlayer` |
| blending or a state machine between many animations | `AnimationTree` |
| a one-off change in code (a UI pop, a fade, a damage flash) | `create_tween()` |

## Tweens

- **A new tween every frame.** `create_tween()` in `_process` starts a new tween on every frame, and the old ones go on fighting it. Make the tween when something happens, and kill the one before it.

```gdscript
var _tween: Tween

func pulse() -> void:
	if _tween and _tween.is_valid():
		_tween.kill()
	_tween = create_tween()
	_tween.tween_property(self, "scale", Vector2(1.2, 1.2), 0.1)
	_tween.tween_property(self, "scale", Vector2.ONE, 0.1)
```

- **Godot 3's `Tween` node.** `Tween.new()`, `add_child(tween)`, `interpolate_property()` and `start()` do not exist in Godot 4. A `Tween` is made with `create_tween()`.
- `create_tween()` on a node ties the tween to that node, and it stops when the node is freed. `get_tree().create_tween()` is tied to nothing and can outlive its target. Use `bind_node()` on it.
- A tween that moves a physics body needs `set_process_mode(Tween.TWEEN_PROCESS_PHYSICS)`.
- `set_loops()` with no argument loops forever. A looped tween has to take time: a loop of steps with no duration is stopped by the engine after a few turns so that the game does not freeze.

## Signals

- `AnimationPlayer.animation_finished` sends the animation name: `func _on_animation_finished(anim_name: StringName)`. From 4.2 the signal is declared on `AnimationMixer`, which `AnimationPlayer` and `AnimationTree` both extend. It still works on an `AnimationPlayer`.
- `AnimatedSprite2D.animation_finished` sends nothing, and it is not emitted for an animation that loops.

## Structure

- `AnimationPlayer` extends `Node`, not `Node2D` or `Node3D`. Transforms do not pass through it. Keep it next to the nodes it animates, not as their parent.
- The conditions and expressions of an `AnimationTree` are case sensitive and use the engine's property names, such as `velocity`.
- `$AnimatedSprite2D.play("run")` every frame is fine, because playing the running animation does not restart it. Calling `stop()` and then `play()` every frame, or switching names on noisy conditions, flickers. Check the state first.
