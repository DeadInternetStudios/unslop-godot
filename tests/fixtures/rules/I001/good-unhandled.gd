extends Node2D

func _ready() -> void:
	add_child(Button.new())

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("jump"):
		print("bang")
