extends Node2D

@export var bat_scene: PackedScene


func _on_timer_timeout() -> void:
	var bat := bat_scene.instantiate()
	add_child(bat)
