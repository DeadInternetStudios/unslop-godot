#! godot 4.7.2
extends Node

func _process(_delta: float) -> void:
	if Input.is_action_just_pressed(&"ui_toggle_fullscreen"): #~ R002
		print("toggle")
