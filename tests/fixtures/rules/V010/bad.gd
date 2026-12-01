#! godot 4.3
extends Node

@onready var music: AudioStreamPlayer = $Music
@onready var anim: AnimationPlayer = $AnimationPlayer

func _ready():
	music.volume_linear = 0.5  #~ V010
	AudioServer.set_bus_volume_linear(0, 0.8)  #~ V010
	anim.play_section("run", 0.0, 1.0)  #~ V010
	var arr: Array = [1, 2, 3]
	print(arr.find_custom(func(x): return x > 1))  #~ V010
	var box = FoldableContainer.new()  #~ V010
	print(box)
