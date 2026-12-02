#! godot 4.9
extends Node

# The facts end at 4.7.2. A name they lack may be new in 4.9, so the finding is advice, not an error.

func _ready() -> void:
	var node := Node.new()
	node.set_visibility_of_everything(true)  #~ A001
	print(Input.get_joy_num_touchpads(0))  #~ A001
