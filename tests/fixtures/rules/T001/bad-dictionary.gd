#! godot 4.3
extends Node

var stats = {"hp": 5, "name": "slime"}
var items: Array = [1, 2, 3]
var scores := {"a": 1}

func _ready():
	var hp := stats["hp"]  #~ T001
	var first := items[0]  #~ T001
	var a := scores["a"]  #~ T001
	var fresh := {"x": 1}
	var x := fresh["x"]  #~ T001
	var y := fresh.x  #~ T001
	var data := JSON.parse_string("{}")  #~ T001
	var last := items.pop_back()  #~ T001
	var other := stats.get("hp")  #~ T001
	var pick := [1, 2].pick_random()  #~ T001
	var nested := fresh.values()[0]  #~ T001
	print(hp, first, a, x, y, data, last, other, pick, nested)
