extends Node2D


func _on_start_pressed() -> void:
	print("start")


func _on_retry_button_pressed() -> void:
	print("retry")


func _on_quit_button_pressed() -> void:
	get_tree().quit()


func _on_hitbox_enemy_body_entered(_body: Node2D) -> void:
	print("enemy")


func _on_hitbox_player_body_entered(_body: Node2D) -> void:
	print("player")


func _on_timer_timeout() -> void:
	print("tick")
