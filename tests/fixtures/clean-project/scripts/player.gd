extends CharacterBody2D
## A player that walks left and right and falls under gravity.

signal landed

@export var speed: float = 200.0
@export var jump_speed: float = 320.0

var _gravity: float = ProjectSettings.get_setting("physics/2d/default_gravity")
var _was_on_floor: bool = false


func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y += _gravity * delta

	if Input.is_action_just_pressed("ui_accept") and is_on_floor():
		velocity.y = -jump_speed

	var direction: float = Input.get_axis("ui_left", "ui_right")
	velocity.x = direction * speed

	move_and_slide()

	if is_on_floor() and not _was_on_floor:
		landed.emit()
	_was_on_floor = is_on_floor()
