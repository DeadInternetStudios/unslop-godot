extends CharacterBody2D

@onready var sprite: Sprite2D = $Sprite2D


func hit() -> void:
	var mat := sprite.material as ShaderMaterial
	mat.set_shader_parameter("flash", 1.0) #~ K001
