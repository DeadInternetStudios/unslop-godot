extends CharacterBody2D


func take_damage() -> void:
	$Sprite2D.material.set_shader_parameter("flash", 1.0) #~ K001
