extends Node2D

func _ready() -> void:
	add_child(Button.new())

func _input(event: InputEvent) -> void:
	if event.is_action_pressed("ui_cancel"):
		print("back")
	if event.is_action_pressed("ui_accept"):
		get_tree().paused = not get_tree().paused
