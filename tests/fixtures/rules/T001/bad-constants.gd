#! godot 4.3
extends Node

const SPEEDS = {"walk": 1, "run": 2}
const STEPS = [1, 2, 3]

func lookup(key, i: int):
	var a := SPEEDS[key]  #~ T001
	var b := STEPS[i]  #~ T001
	var c := SPEEDS["walk"]
	var d := STEPS[1]
	return [a, b, c, d]
