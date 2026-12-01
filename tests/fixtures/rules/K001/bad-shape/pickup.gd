extends Area2D

@export var radius := 24.0


func _ready() -> void:
	$CollisionShape2D.shape.radius = radius #~ K001
