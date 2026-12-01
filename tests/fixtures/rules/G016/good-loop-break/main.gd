extends Node

@export var enemies: Array[Node] = []


func _on_bomb_exploded() -> void:
	for enemy in enemies:
		if enemy.is_in_group("armored"):
			$Hit.play()
			break
