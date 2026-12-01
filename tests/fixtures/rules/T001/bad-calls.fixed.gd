#! godot 4.3
extends Node2D

func damage_for(level):
	return level * 3

func fast():
	return 5

func _ready():
	var d = damage_for(2)
	var f = fast()
	var hp = clamp(10, 0, 5)
	var big = max(1, 2)
	var mid = lerp(0.0, 1.0, 0.5)
	var dist = abs(-3)
	var cut = snapped(3.14159, 0.01)
	var low = floor(2.5)
	var m = get_meta("m")
	var p = get("modulate")
	var cb := Callable(self, "fast")
	var r = cb.call()
	var parsed = str_to_var("1")
	var t = call("fast")
	print(d, f, hp, big, mid, dist, cut, low, m, p, r, parsed, t)
