#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0

@onready var timer: Timer = $Timer
@onready var button: Button = $Button

func _ready():
	timer.timeout.connect(_on_timeout)
	button.pressed.connect(_on_pressed.bind(1, 2))
	button.pressed.connect(_on_pressed, CONNECT_ONE_SHOT)
	connect("tree_exited", _on_exit)
	button.disconnect("pressed", _on_pressed)
	if button.is_connected("pressed", _on_pressed):
		pass
	var tween := create_tween()
	tween.tween_property(self, "position", Vector2(100, 0), 1.0)

func _physics_process(delta):
	velocity = Input.get_vector("left", "right", "up", "down") * SPEED
	move_and_slide()
	move_and_collide(velocity * delta)

func _input(event):
	if event.is_action_pressed("ui_accept"):
		get_viewport().set_input_as_handled()

func _on_timeout():
	pass

func _on_pressed(a = 0, b = 0):
	pass

func _on_exit():
	pass
