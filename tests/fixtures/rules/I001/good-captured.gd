extends Node3D

func _ready() -> void:
	add_child(Button.new())
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		rotate_y(-event.relative.x * 0.003)
	if event is InputEventMouseButton and event.pressed:
		print("jump")
