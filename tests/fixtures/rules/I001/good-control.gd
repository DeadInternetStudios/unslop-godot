extends Control

func _ready() -> void:
	add_child(Button.new())

func _input(event: InputEvent) -> void:
	if event.is_action_pressed("jump"):
		print("bang")
