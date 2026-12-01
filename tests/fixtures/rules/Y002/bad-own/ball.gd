extends RigidBody2D


func _ready() -> void:
	scale = Vector2(2, 2) #~ Y002


func turn() -> void:
	scale.x = -1 #~ Y002
