extends CharacterBody2D


func _physics_process(_delta: float) -> void:
	var dir := Input.get_axis("move_left", "move_right") #~ R002
	if Input.is_action_just_pressed("jump"):
		velocity.y = -300.0
	if Input.is_action_pressed("shoot"): #~ R002
		print("bang")
	if Input.is_action_pressed("ui_accept"):
		print("ok")
	velocity.x = dir * 100.0
	move_and_slide()


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("dash"): #~ R002
		print("dash")
