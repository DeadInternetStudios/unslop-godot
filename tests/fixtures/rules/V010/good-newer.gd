#! godot 4.7
extends Node

# The same calls as bad.gd, in a project that targets a version that has them.
@onready var music: AudioStreamPlayer = $Music
@onready var anim: AnimationPlayer = $AnimationPlayer

func _ready():
	music.volume_linear = 0.5
	AudioServer.set_bus_volume_linear(0, 0.8)
	anim.play_section("run", 0.0, 1.0)
	var arr: Array = [1, 2, 3]
	print(arr.find_custom(func(x): return x > 1))
	var box = FoldableContainer.new()
	print(box)
