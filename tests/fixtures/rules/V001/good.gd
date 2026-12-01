#! godot 4.3
extends CharacterBody2D

class_name Quat2D

var basis_copy: Transform3D = Transform3D.IDENTITY
var names: PackedStringArray = PackedStringArray()
var rotation_q := Quaternion()

func _ready() -> void:
	var node: Node3D = null
	var obj: RefCounted = RefCounted.new()
	if node is Node3D:
		print("a 3D node")
