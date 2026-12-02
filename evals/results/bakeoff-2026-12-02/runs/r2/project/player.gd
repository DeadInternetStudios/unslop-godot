extends CharacterBody2D

signal collected(value)

@export var speed = 220
@onready var sprite = $Sprite


func _ready():
	motion_mode = CharacterBody2D.MOTION_MODE_FLOATING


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
	velocity = dir.normalized() * speed
	move_and_slide()
	if dir != Vector2.ZERO:
		sprite.rotation = dir.angle()


func _on_Area2D_area_entered(area):
	if area.is_in_group("orb"):
		emit_signal("collected", area.value)
		area.queue_free()
