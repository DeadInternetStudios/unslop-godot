#! godot 4.3
extends Node2D

func damage_for(level):
	return level * 3

func fast():
	return 5

func _ready():
	var d := damage_for(2)  #~ T001
	var f := fast()  #~ T001
	var hp := clamp(10, 0, 5)  #~ T001
	var big := max(1, 2)  #~ T001
	var mid := lerp(0.0, 1.0, 0.5)  #~ T001
	var dist := abs(-3)  #~ T001
	var cut := snapped(3.14159, 0.01)  #~ T001
	var low := floor(2.5)  #~ T001
	var m := get_meta("m")  #~ T001
	var p := get("modulate")  #~ T001
	var cb := Callable(self, "fast")
	var r := cb.call()  #~ T001
	var parsed := str_to_var("1")  #~ T001
	var t := call("fast")  #~ T001
	print(d, f, hp, big, mid, dist, cut, low, m, p, r, parsed, t)
