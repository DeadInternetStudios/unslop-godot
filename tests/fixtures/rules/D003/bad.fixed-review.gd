#! godot 4.3
extends Node2D

const FOLLOW = 0.2

@onready var camera: Camera2D = $Camera2D

var target := Vector2.ZERO
var heading := 0.0

func _process(delta):
	position = lerp(position, target, 1.0 - exp(-6.32 * delta))
	position = position.lerp(target, 1.0 - exp(-6.32 * delta))
	rotation = lerp_angle(rotation, heading, 1.0 - exp(-13.39 * delta))
	modulate.a = lerpf(modulate.a, 0.0, 1.0 - exp(-3.08 * delta))
	scale += (Vector2.ONE - scale) * (1.0 - exp(-17.26 * delta))
	camera.zoom = camera.zoom.lerp(Vector2.ONE, 1.0 - exp(-6.32 * delta))
