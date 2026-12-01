#! godot 4.3
extends Control

func _ready():
	rect_position = Vector2(10, 10)  #~ V004
	rect_size = Vector2(100, 40)  #~ V004
	rect_min_size = Vector2(0, 20)  #~ V004
	margin_left = 4  #~ V004
	var label: Label = $Label
	label.autowrap = true  #~ V004
	pause_mode = 2  #~ V004
	var body: Node3D = $Body
	body.translation = Vector3.ZERO  #~ V004
	body.rotation_degrees.y = 90
	var shape: CollisionShape2D = $Shape
	print(label, shape)
