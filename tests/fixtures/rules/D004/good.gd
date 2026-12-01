#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0

var spawn := Vector2(100, 100)

func _ready():
	position = spawn

func _physics_process(delta):
	velocity = Input.get_vector("left", "right", "up", "down") * SPEED
	move_and_slide()
	position.x = clamp(position.x, 0.0, 640.0)
	position = position.clamp(Vector2.ZERO, Vector2(640, 480))

func respawn():
	global_position = spawn
	velocity = Vector2.ZERO

func _process(delta):
	$Sprite2D.position.y = sin(Time.get_ticks_msec() / 200.0) * 4.0
