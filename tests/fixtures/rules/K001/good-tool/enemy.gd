@tool
extends CharacterBody2D


func preview() -> void:
	$Sprite2D.material.set_shader_parameter("flash", 1.0)
