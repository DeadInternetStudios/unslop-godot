#! godot 4.8
extends Node

func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and event.alt_pressed and event.keycode == KEY_ENTER: #~ V015
		toggle_screen()

func toggle_screen() -> void:
	if DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN:
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
	else:
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN)

func _process(_delta: float) -> void:
	if Input.is_action_just_pressed(&"ui_toggle_fullscreen"): #~ V015
		get_window().mode = Window.MODE_WINDOWED if get_window().mode == Window.MODE_FULLSCREEN else Window.MODE_FULLSCREEN
