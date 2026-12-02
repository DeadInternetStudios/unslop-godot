extends KinematicBody2D
# A fast spider. Runs at the player and bites.

signal died(where, points)

export var speed = 62
export var hp = 2
export var points = 25
onready var sprite = $Body
var velocity = Vector2.ZERO
var target = null


func _ready():
	target = get_tree().get_first_node_in_group("player")
	sprite.play("walk_down")


func _physics_process(delta):
	if target == null:
		return
	var dir = (target.global_position - global_position).normalized()
	velocity = move_and_slide(dir * speed)
	if absf(dir.x) > absf(dir.y):
		sprite.play("walk_right" if dir.x > 0 else "walk_left")
	else:
		sprite.play("walk_down" if dir.y > 0 else "walk_up")


func hit(damage):
	hp -= damage
	if hp <= 0:
		emit_signal("died", global_position, points)
		queue_free()


func _on_hurtbox_body_entered(body):
	if body.has_method("take_damage"):
		body.take_damage(1)
