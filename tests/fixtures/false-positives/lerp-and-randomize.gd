#! godot 4.3
extends Node2D

# lerp with a delta weight is a fair approximation, and randomize() is redundant in 4.x but harmless.
var speed := 5.0

func _ready():
	randomize()

func _process(delta):
	position.x = lerp(position.x, 100.0, speed * delta)
