#! godot 4.3
extends Control

# A variable the script declares itself may carry an old name.
var rect_size_cache = Vector2.ZERO

func _ready():
	position = Vector2(10, 10)
	size = Vector2(100, 40)
	custom_minimum_size = Vector2(0, 20)
	offset_left = 4
	var label: Label = $Label
	label.autowrap_mode = TextServer.AUTOWRAP_WORD
	process_mode = Node.PROCESS_MODE_ALWAYS
	var body: Node3D = $Body
	body.position = Vector3.ZERO
	body.rotation_degrees.y = 90
	rect_size_cache = size
