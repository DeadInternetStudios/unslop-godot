extends Node2D

func _ready() -> void:
	add_child(Button.new())

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("jump"):
		jump()
	if event is InputEventMouseButton and event.pressed:
		print(event.position)

func jump() -> void:
	print("bang")
