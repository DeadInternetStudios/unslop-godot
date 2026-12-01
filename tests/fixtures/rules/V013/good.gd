#! godot 4.3
extends Node2D

@onready var cam: Camera2D = $Camera2D


func _ready():
	var save = FileAccess.open("user://save.dat", FileAccess.READ)
	if save:
		print(save.get_as_text())
	get_window().mode = Window.MODE_FULLSCREEN
	var screen = DisplayServer.screen_get_size()
	cam.enabled = true
	var moved = global_transform * Vector2.ONE
	var text = JSON.stringify({"a": 1})
	print(save, screen, moved, text)
