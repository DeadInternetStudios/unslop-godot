#! godot 4.3
extends Node2D

var target = null
var timer: Timer

func _ready():
	var state = null
	var pos = target.position
	var dist = target.distance_to(Vector2.ZERO)
	var wait := timer.wait_time
	print(state, pos, dist, wait)
