extends Node2D

@export var ball: RigidBody2D


func _ready() -> void:
	ball.scale *= 2.0 #~ Y002
	(get_node("Other") as RigidBody2D).set_scale(Vector2(3, 3)) #~ Y002
