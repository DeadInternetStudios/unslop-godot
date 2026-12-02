extends CharacterBody2D

signal died

var speed := 40.0
var hp := 3
var gravity = ProjectSettings.get_setting("physics/2d/default_gravity")


func _ready():
	add_to_group("enemies")
	$Shape.disabled = false


func _physics_process(delta):
	velocity.y += gravity * delta
	velocity.x = -speed
	move_and_slide()


func hurt(amount):
	hp -= amount
	if hp <= 0:
		died.emit()
		queue_free()
