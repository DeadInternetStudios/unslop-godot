extends RigidBody3D


func turn() -> void:
	scale.x = -1
	scale = Vector3(-1, 1, 1)
