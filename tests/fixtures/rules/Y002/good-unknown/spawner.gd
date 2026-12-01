extends Node2D

@export var scene: PackedScene


func spawn() -> void:
	var thing = scene.instantiate()
	thing.scale = Vector2(2, 2)
	add_child(thing)


func _on_body_entered(body) -> void:
	body.scale = Vector2(2, 2)
