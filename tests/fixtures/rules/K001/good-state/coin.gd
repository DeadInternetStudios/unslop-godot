extends Area2D

@export var state: GameState


func _on_body_entered(_body: Node) -> void:
	state.coins += 1
	state.coins_changed.emit(state.coins)
	queue_free()
