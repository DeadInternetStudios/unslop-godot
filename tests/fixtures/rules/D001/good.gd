#! godot 4.3
extends Node2D

const SPEED := 120.0
var charge := 0.0

func _ready():
	# Once, at setup: not a per-frame change.
	position.x += 2
	rotation += 0.1

func _process(delta):
	position.x += SPEED * delta
	rotation += 0.1 * delta
	rotate(0.05 * delta)
	modulate.a -= 0.5 * delta
	position += Vector2(1, 0) * SPEED * delta
	rotation = rotation + 2.0 * delta
	# Scratch values are not node properties.
	var offset = Vector2.ZERO
	offset.x += 5
	var step = 3
	step += 1
	charge += 1.0
	print(offset, step, charge)
	# A wrap puts the value back inside its range once it has left it.
	if position.x < -320:
		position.x += 320
	if rotation > TAU:
		rotation = rotation - TAU

func _unhandled_input(event):
	if event.is_action_pressed("jump"):
		position.y -= 10
