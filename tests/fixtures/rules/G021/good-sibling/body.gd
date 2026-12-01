extends CharacterBody2D


func die() -> void:
	%Sound.play()
	$Anim.play("die")
	queue_free()
