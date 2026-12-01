#! godot 4.3
extends Node2D

func _ready():
	var a = Mathf.Abs(-2.5)  #~ A004
	var b = Mathf.Max(1, 5)  #~ A004
	var c = Mathf.Clamp01(a)  #~ A004
	var d = Mathf.Sqrt(16.0)  #~ A004
	var e = Mathf.Lerp(0.0, 10.0, 0.5)  #~ A004
	var f = Mathf.PI * Mathf.Deg2Rad  #~ A004, A004
	var g = Random.Range(0, 10)  #~ A004
	var h = Random.Range(0.5f, 2f)  #~ A004
	print(a, b, c, d, e, f, g, h)
