extends Node2D

func _ready() -> void:
	add_child(Button.new())

func _input(event: InputEvent) -> void:
	if event.is_action_pressed("jump"):
		get_viewport().set_input_as_handled()
		print("bang")
