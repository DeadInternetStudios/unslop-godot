#! godot 4.3
extends KinematicBody2D  #~ V001

var basis_copy: Transform = Transform.IDENTITY  #~ V001, V001
var names: PoolStringArray = PoolStringArray()  #~ V001, V001
var rotation_q := Quat()  #~ V001

func _ready() -> void:
	var node: Spatial = null  #~ V001
	var obj: Reference = Reference.new()  #~ V001, V001
	if node is Spatial:  #~ V001
		print("a 3D node")
