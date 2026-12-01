#! godot 4.3
extends Node2D

var target := null  #~ T001
var timer: Timer

func _ready():
	var state := null  #~ T001
	var pos := target.position  #~ T001
	var dist := target.distance_to(Vector2.ZERO)  #~ T001
	var wait := timer.wait_time
	print(state, pos, dist, wait)
