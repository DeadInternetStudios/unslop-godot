extends Node2D

func _on_area_2d_body_entered(body: Node2D) -> void:
	print(body)

func _on_button_pressed() -> void:
	print("pressed")

func _on_timer_timeout() -> void:
	print("tick")

func _on_slot_pressed(slot: int) -> void:
	print(slot)
