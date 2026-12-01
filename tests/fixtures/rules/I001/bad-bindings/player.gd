extends Node2D

func _ready() -> void:
	add_child(Button.new())

func _input(event: InputEvent) -> void: #~ I001
	if event.is_action_pressed("shoot"):
		print("bang")
