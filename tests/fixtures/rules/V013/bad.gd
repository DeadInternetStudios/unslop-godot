#! godot 4.3
extends Node2D

@onready var cam: Camera2D = $Camera2D


func _ready():
	var save = File.new()  #~ V013
	if save.file_exists("user://save.dat"):
		save.open("user://save.dat", File.READ)
	OS.window_fullscreen = true  #~ V013
	var screen = OS.get_screen_size()  #~ V013
	cam.current = true  #~ V013
	var moved = global_transform.xform(Vector2.ONE)  #~ V013
	var text = JSON.print({"a": 1})  #~ V013
