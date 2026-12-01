#! godot 4.3
extends Node2D

func _ready():
	var a = absf(-2.5)
	var b = maxi(1, 5)
	var c = clampf(a, 0.0, 1.0)
	var d = sqrt(16.0)
	var e = lerpf(0.0, 10.0, 0.5)
	var f = PI * (PI / 180.0)
	var g = randi_range(0, 9)
	var h = randf_range(0.5, 2.0)
	print(a, b, c, d, e, f, g, h)
