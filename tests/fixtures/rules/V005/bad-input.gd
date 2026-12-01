#! godot 4.3
extends Node

func _input(event):
	if event.is_action_pressed("ui_accept"):
		get_tree().set_input_as_handled()  #~ V005
