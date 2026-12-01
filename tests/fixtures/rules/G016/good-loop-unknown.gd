extends Node

@export var enemies: Array[Node] = []
@export var hit: AudioStreamPlayer


func _on_bomb_exploded() -> void:
	for enemy in enemies:
		enemy.queue_free()
		hit.play()
