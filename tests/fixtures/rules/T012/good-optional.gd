#! godot 4.3
extends Node

# Extra parameters with a default are accepted by the engine.
func _physics_process(delta: float, extra: int = 0):
	print(delta, extra)
