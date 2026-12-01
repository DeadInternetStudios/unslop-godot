extends Node


func test_flash() -> void:
	$Sprite2D.material.set_shader_parameter("flash", 1.0)
