#! godot 4.3
extends KinematicBody2D  #~ V001

var speed = 200
var velocity = Vector2()

func _process(delta):
	position.x += 2  #~ D004
	velocity = Vector2(speed * delta, 0)  #~ D002
	velocity = move_and_slide(velocity)  #~ V005, D004
