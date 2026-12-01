#! godot 4.3
extends Node2D

# The virtual callbacks are meant to be overridden, and these names belong to the script.
func _ready():
	pass

func _process(delta):
	pass

func _to_string() -> String:
	return "enemy"

func get_display_name() -> String:
	return "enemy"

func die():
	queue_free()

func place_at(x, y):
	position = Vector2(x, y)

# A function may have the name of an engine property or signal.
func visible_area():
	return Rect2()

func position_in_grid():
	return Vector2i.ZERO
