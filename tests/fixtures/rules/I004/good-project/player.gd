extends CharacterBody2D

var edge := 24.0


func _physics_process(_delta: float) -> void:
	look_at(get_global_mouse_position())
	var mouse := get_viewport().get_mouse_position()
	if mouse.x < edge:
		velocity.x = -100.0
	elif mouse.x > get_viewport_rect().size.x - edge:
		velocity.x = 100.0
	velocity.y = 0.0
	var size := get_viewport().get_mouse_position().x / get_viewport_rect().size.x
	print(size)
	move_and_slide()
