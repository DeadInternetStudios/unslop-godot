extends CharacterBody2D

signal died

var speed := 40.0
var hp := 3


func _ready():
	add_to_group("enemies")
	$Shape.set_enabled(true)


func _physics_process(delta):
	velocity += get_gravity() * delta
	velocity.x = -speed
	move_and_slide()


func hurt(amount):
	hp -= amount
	if hp <= 0:
		died.emit()
		queue_free()
