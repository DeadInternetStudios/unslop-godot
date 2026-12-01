#! godot 4.3
extends Node2D

var frames = 0
var ticks := 0
var blink_frames: int = 0

func _process(delta):
	frames += 1  #~ D005
	if frames >= 60:
		frames = 0
		print("one second")
	ticks = ticks + 1  #~ D005
	if ticks % 30 == 0:
		visible = not visible
	blink_frames += 1
	if blink_frames > 1:
		pass
