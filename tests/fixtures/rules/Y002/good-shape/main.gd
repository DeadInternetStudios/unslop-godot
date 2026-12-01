extends Node2D

@export var shape_node: CollisionShape2D


func _ready() -> void:
	$Ball/CollisionShape2D.scale = Vector2(2, 2)
	$Ball/Sprite2D.scale = Vector2(2, 2)
	shape_node.scale *= 1.5
