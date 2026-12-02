extends KinematicBody2D

signal collected(value)

export var speed = 220
onready var sprite = $Sprite

var velocity = Vector2.ZERO


func _physics_process(delta):
	var dir = Vector2.ZERO
	if Input.is_action_pressed("ui_right"):
		dir.x += 1
	if Input.is_action_pressed("ui_left"):
		dir.x -= 1
	if Input.is_action_pressed("ui_down"):
		dir.y += 1
	if Input.is_action_pressed("ui_up"):
		dir.y -= 1
	velocity = move_and_slide(dir.normalized() * speed)
	if dir != Vector2.ZERO:
		sprite.rotation = dir.angle()


func _on_Area2D_area_entered(area):
	if area.is_in_group("orb"):
		emit_signal("collected", area.value)
		area.queue_free()
