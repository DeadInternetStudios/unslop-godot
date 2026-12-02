extends Node2D


func _process(delta):
	position.x -= 4
	if position.x < -320:
		position.x += 320
