#! godot 4.3
extends CharacterBody2D

var spawn_point := Vector2(64, 64)
var synced_position := Vector2.ZERO

func _physics_process(delta):
	if position.y > 1000.0:
		position = spawn_point
	position = synced_position
	rotation = velocity.angle()
	move_and_slide()
