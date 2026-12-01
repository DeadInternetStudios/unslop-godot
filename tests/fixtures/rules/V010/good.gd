#! godot 4.3
extends Node

@onready var music: AudioStreamPlayer = $Music
@onready var anim: AnimationPlayer = $AnimationPlayer

func _ready():
	music.volume_db = -6.0
	AudioServer.set_bus_volume_db(0, -2.0)
	anim.play("run")
	var arr: Array = [1, 2, 3]
	print(arr.filter(func(x): return x > 1))
	var box = VBoxContainer.new()
	print(box)
