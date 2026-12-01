extends CharacterBody2D


func _physics_process(_delta: float) -> void:
	look_at(get_global_mouse_position())
	var mouse := get_global_mouse_position()
	var dir := global_position.direction_to(mouse)
	velocity = dir * 200.0
	move_and_slide()


func shoot() -> void:
	var bullet := Node2D.new()
	bullet.global_position = get_global_mouse_position()
	get_parent().add_child(bullet)
