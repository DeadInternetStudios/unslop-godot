#! godot 4.3
extends Node2D

var elapsed := 0.0

func _process(delta):
	elapsed = Time.get_ticks_msec() / 1000.0
	Engine.time_scale = 0.5
	position.x += 10.0 * delta
	if elapsed > 10.0:
		get_tree().quit()

func _physics_process(delta):
	var step = get_physics_process_delta_time()
	print(step)

func helper():
	return get_process_delta_time()
