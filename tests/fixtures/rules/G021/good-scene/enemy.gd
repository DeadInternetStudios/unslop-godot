extends CharacterBody2D


func die() -> void:
	$Sound.play()
	queue_free()
