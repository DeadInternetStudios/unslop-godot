#! godot 4.3
extends Node

func _input(event):
	if event is InputEventMouseButton and event.button_index == BUTTON_LEFT:  #~ V006
		print("left")
	if event is InputEventKey and event.scancode == KEY_CONTROL:  #~ V004, V006
		print("ctrl")

func _ready():
	pause_mode = PAUSE_MODE_PROCESS  #~ V004, V006
	var c = Color.red  #~ V006
	var d = Color.darkgray  #~ V006
	var t = TYPE_INT_ARRAY  #~ V006
	print(c, d, t, MARGIN_LEFT)  #~ V006
