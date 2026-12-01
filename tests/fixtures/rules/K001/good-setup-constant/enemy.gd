extends CharacterBody2D


func _ready() -> void:
	$Sprite2D.material.set_shader_parameter("flash", 0.0)
