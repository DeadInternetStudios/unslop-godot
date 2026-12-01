#! godot 4.3
extends RefCounted

# RefCounted has no get_name(), set_position() or add_child().
func get_name() -> String:
	return "plain"

func set_position(x, y):
	pass

func add_child(node):
	pass
