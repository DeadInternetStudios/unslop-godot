#! godot 4.3
extends RigidBody3D

var drag := Vector3.ZERO

func _physics_process(delta):
	if freeze:
		global_transform.origin += drag * delta
