extends Node2D


func hurt() -> void:
	$Sprite2D.material.set_shader_parameter("flash", 1.0) #~ K001
