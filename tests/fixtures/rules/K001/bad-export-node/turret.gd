extends Node2D

@export var sprite: Sprite2D


func flash() -> void:
	sprite.material.set_shader_parameter("flash", 1.0) #~ K001
