#! godot 4.3
extends Node

const BUTTON_LEFT_LABEL = "left"

func _input(event):
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		print(BUTTON_LEFT_LABEL)
	if event is InputEventKey and event.keycode == KEY_CTRL:
		print("ctrl")

func _ready():
	process_mode = Node.PROCESS_MODE_ALWAYS
	var c = Color.RED
	var d = Color.DARK_GRAY
	var t = TYPE_PACKED_INT32_ARRAY
	print(c, d, t, SIDE_LEFT)
