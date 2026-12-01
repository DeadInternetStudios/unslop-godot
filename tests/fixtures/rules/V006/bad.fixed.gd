#! godot 4.3
extends Node

func _input(event):
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		print("left")
	if event is InputEventKey and event.scancode == KEY_CTRL:  #~ V004
		print("ctrl")

func _ready():
	process_mode = PROCESS_MODE_ALWAYS
	var c = Color.RED
	var d = Color.DARK_GRAY
	var t = TYPE_PACKED_INT32_ARRAY
	print(c, d, t, SIDE_LEFT)
