extends Node2D

func _on_area_2d_body_entered() -> void: #~ R016
	print("entered")

func _on_button_pressed(label) -> void: #~ R016
	print(label)

func _on_timer_timeout() -> void:
	print("tick")
