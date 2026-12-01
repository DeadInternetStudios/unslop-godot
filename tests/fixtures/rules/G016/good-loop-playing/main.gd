extends Node

@export var enemies: Array[Node] = []


func _on_bomb_exploded() -> void:
	for enemy in enemies:
		enemy.queue_free()
		if not $Hit.playing:
			$Hit.play()
