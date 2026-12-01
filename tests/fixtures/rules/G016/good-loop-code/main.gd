extends Node

@export var enemies: Array[Node] = []


func _ready() -> void:
	$Hit.max_polyphony = 8


func _on_bomb_exploded() -> void:
	for enemy in enemies:
		enemy.queue_free()
		$Hit.play()
