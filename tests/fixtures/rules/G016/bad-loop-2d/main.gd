extends Node2D

@onready var pop: AudioStreamPlayer2D = $Pop


func burst(count: int) -> void:
	var i := 0
	while i < count:
		pop.play() #~ G016
		i += 1
