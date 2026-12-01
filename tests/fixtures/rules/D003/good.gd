#! godot 4.3
extends Node2D

@export var speed := 6.0
var target := Vector2.ZERO

func _ready():
	position = lerp(position, target, 0.5)

func _process(delta):
	position = lerp(position, target, 1.0 - exp(-speed * delta))
	position = lerp(position, target, speed * delta)
	position = position.lerp(target, 5.0 * delta)
	var tint := Color.WHITE.lerp(Color.RED, 0.5)
	var half := lerpf(0.0, 10.0, 0.5)
	modulate = tint
	print(half)
	if Input.is_action_just_pressed("jump"):
		position = lerp(position, target, 0.5)
	scale = lerp(scale, Vector2.ONE, 1.0)

func _physics_process(delta):
	# physics ticks come at a fixed rate, so a fixed weight is steady
	position = lerp(position, target, 0.3)
