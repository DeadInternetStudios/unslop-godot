#! godot 4.3
extends Node

signal finished
var mode = 1

func pick(c: bool, n: int, f: float):
	var a := n if c else f  #~ T001
	var b := 1 if c else 2.0  #~ T001
	var d := "x" if c else &"y"  #~ T001
	var w := await finished  #~ T001
	var m := mode if c else 0  #~ T001
	var timer := get_tree().create_timer(1.0)
	var r := await timer.timeout  #~ T001
	print(a, b, d, w, m, r)
