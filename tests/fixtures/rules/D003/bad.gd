#! godot 4.3
extends Node2D

const FOLLOW = 0.2

@onready var camera: Camera2D = $Camera2D

var target := Vector2.ZERO
var heading := 0.0

func _process(delta):
	position = lerp(position, target, 0.1)  #~ D003
	position = position.lerp(target, 0.1)  #~ D003
	rotation = lerp_angle(rotation, heading, FOLLOW)  #~ D003
	modulate.a = lerpf(modulate.a, 0.0, 0.05)  #~ D003
	scale += (Vector2.ONE - scale) * 0.25  #~ D003
	camera.zoom = camera.zoom.lerp(Vector2.ONE, 0.1)  #~ D003
