extends CharacterBody2D


func die() -> void:
	$DeathSound.play() #~ G021
	$Sprite.hide()
	queue_free()
