#! godot 4.3
extends Node2D

var elapsed := 0.0
var jumps := 0
var step := 0
var spread := 0
var settle_frames := 0
var samples := 0
var total_ms := 0.0

func _process(delta):
	elapsed += delta
	if elapsed >= 1.0:
		elapsed = 0.0
	if Input.is_action_just_pressed("jump"):
		jumps += 1
		if jumps > 3:
			queue_free()
	step += 1
	if step == 1:
		print("first frame")
	# spreading work over a few frames is frame counting on purpose
	spread += 1
	if spread % 6 == 0:
		print("refresh")
	# waiting for the first frames to render, once
	settle_frames += 1
	if settle_frames == 40:
		get_tree().quit()
	# a statistic
	samples += 1
	total_ms += delta * 1000.0
	if samples >= 120:
		print(total_ms / samples)
