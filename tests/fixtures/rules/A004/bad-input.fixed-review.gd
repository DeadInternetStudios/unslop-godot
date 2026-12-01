#! godot 4.3
extends CharacterBody2D

func _physics_process(delta):
	var h = Input.get_axis("ui_left", "ui_right")
	var v = Input.get_axis("ui_down", "ui_up")
	if Input.is_key_pressed(KEY_SPACE):
		velocity.y = -300
	if Input.is_action_just_pressed("jump"):
		velocity.y = -400
	if Input.GetKeyDown(KeyCode.E):  #~ A004
		pass
	velocity.x = h * 200 + v
	move_and_slide()
