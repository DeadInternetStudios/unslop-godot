extends CharacterBody2D

@export var speed = 90.0
@export var jump_force = -260.0
@export @onready var sprite: Sprite2D = $Sprite2D

var gravity = ProjectSettings.get_setting("physics/2d/default_gravity")


func _ready(delta):
	sprite.modulate = Color.WHITE


func _physics_process(delta):
	if not is_on_floor():
		velocity.y += gravity * delta
	if Input.is_action_just_pressed("jump") and is_on_floor():
		velocity.y = jump_force
	var direction = Input.get_axis("ui_left", "ui_right")
	velocity.x = direction * speed * delta
	move_and_slide(velocity)
