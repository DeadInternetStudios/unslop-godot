extends Node2D


func _process(delta):
	position.x -= 240.0 * delta
	if position.x < -320:
		position.x += 320
