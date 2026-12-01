extends CharacterBody2D


func _ready() -> void:
	$Sprite2D.material = $Sprite2D.material.duplicate()


func take_damage() -> void:
	$Sprite2D.material.set_shader_parameter("flash", 1.0)
