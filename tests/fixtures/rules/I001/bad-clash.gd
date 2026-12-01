extends Node2D

func _ready() -> void:
	add_child(Button.new())

func _input(event: InputEvent) -> void: #~ I001
	if event.is_action_pressed("jump"):
		jump()

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("left"):
		print("left")

func jump() -> void:
	print("jump")
