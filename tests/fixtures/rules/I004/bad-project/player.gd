extends CharacterBody2D


func _physics_process(_delta: float) -> void:
	look_at(get_viewport().get_mouse_position()) #~ I004
	var mouse := get_viewport().get_mouse_position() #~ I004
	var dir := global_position.direction_to(mouse)
	velocity = dir * 200.0
	move_and_slide()


func shoot() -> void:
	var bullet := Node2D.new()
	bullet.global_position = get_viewport().get_mouse_position() #~ I004
	get_parent().add_child(bullet)
