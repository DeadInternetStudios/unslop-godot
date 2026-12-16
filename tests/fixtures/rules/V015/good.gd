#! godot 4.8
extends Node

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("ui_toggle_fullscreen"):
		print(get_window().mode)
	elif event is InputEventKey and event.alt_pressed and event.keycode == KEY_F11:
		get_window().mode = Window.MODE_FULLSCREEN

func _process(_delta: float) -> void:
	if not Input.is_action_just_pressed("ui_toggle_fullscreen"):
		get_window().mode = Window.MODE_WINDOWED

func _on_fullscreen_pressed() -> void:
	DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN)
