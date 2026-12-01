extends CharacterBody2D


func _ready() -> void:
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://flash.gdshader")
	$Sprite2D.material = mat


func take_damage() -> void:
	$Sprite2D.material.set_shader_parameter("flash", 1.0)
