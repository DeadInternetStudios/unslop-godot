extends RigidBody3D


func grow(amount: float) -> void:
	self.scale = Vector3.ONE * amount #~ Y002
	scale.y = 3.0
