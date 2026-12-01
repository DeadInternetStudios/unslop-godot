extends CharacterBody2D

@export var health := 3


func take_damage(amount: int) -> void:
	health -= amount
	$Sprite2D.material.set_shader_parameter("flash", 1.0) #~ K001
	await get_tree().create_timer(0.1).timeout
	$Sprite2D.material.set_shader_parameter("flash", 0.0)
	if health <= 0:
		queue_free()
